package no.nav.openinghours.dailycache

import no.nav.openinghours.evaluator.OpeningHoursEvaluator
import no.nav.openinghours.model.db.ServiceType
import no.nav.openinghours.service.OhGroupService
import no.nav.openinghours.service.RuleService
import no.nav.openinghours.service.ServiceService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.bean.override.convention.TestBean
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.TransactionDefinition
import org.springframework.transaction.support.TransactionTemplate
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.util.UUID

@SpringBootTest
@Testcontainers
class OpeningHoursDailyCacheInvalidatorTest {

    companion object {
        @Container
        val postgres = PostgreSQLContainer("postgres:15")

        @JvmStatic
        @DynamicPropertySource
        fun overrideProps(registry: DynamicPropertyRegistry) {
            registry.add("spring.datasource.url", postgres::getJdbcUrl)
            registry.add("spring.datasource.username", postgres::getUsername)
            registry.add("spring.datasource.password", postgres::getPassword)
        }

        // Thursday 2026-01-15 is not a Norwegian public holiday, so the cache keeps redDay=false.
        @JvmStatic
        fun fixedNonHolidayClock(): Clock = Clock.fixed(Instant.parse("2026-01-15T09:00:00Z"), ZoneId.of("Europe/Oslo"))
    }

    @TestBean(name = "clock", methodName = "fixedNonHolidayClock")
    lateinit var clock: Clock

    @MockitoSpyBean lateinit var cache: OpeningHoursDailyCache
    @Autowired lateinit var serviceService: ServiceService
    @Autowired lateinit var groupService: OhGroupService
    @Autowired lateinit var ruleService: RuleService
    @Autowired lateinit var txManager: PlatformTransactionManager

    private fun unique(prefix: String) = "$prefix-${UUID.randomUUID()}"

    @Test
    fun `cache reflects committed service, group and rule changes without manual refresh`() {
        val rule = ruleService.upsert(unique("rule"), "??.??.???? ? ? 08:00-16:00", "Header", "Text")
        val group = groupService.save(unique("group"), listOf(rule.id))
        val service = serviceService.save(unique("service"), ServiceType.TJENESTE, ohGroupId = group.id)

        assertThat(cache.getForService(service.id)?.displayData?.openingHours).isEqualTo("08:00-16:00")

        ruleService.update(rule.id, null, "??.??.???? ? ? 07:00-15:00", null, null)
        assertThat(cache.getForService(service.id)?.displayData?.openingHours).isEqualTo("07:00-15:00")

        groupService.removeRuleFromGroup(group.id, rule.id)
        assertThat(cache.getForService(service.id)?.displayData)
            .isEqualTo(OpeningHoursEvaluator.DEFAULT_DISPLAY_DATA)

        serviceService.delete(service.id)
        assertThat(cache.getForService(service.id)).isNull()
    }

    @Test
    fun `cache is not refreshed when the transaction rolls back`() {
        val name = unique("rolled-back")
        var serviceId: UUID? = null

        TransactionTemplate(txManager).executeWithoutResult { status ->
            serviceId = serviceService.save(name, ServiceType.TJENESTE).id
            status.setRollbackOnly()
        }

        assertThat(cache.getForService(requireNotNull(serviceId))).isNull()
    }

    @Test
    fun `setting and removing a service group refreshes the cache`() {
        val rule = ruleService.upsert(unique("rule"), "??.??.???? ? ? 09:00-11:00", null, null)
        val group = groupService.save(unique("group"), listOf(rule.id))
        val service = serviceService.save(unique("service"), ServiceType.TJENESTE)

        serviceService.setOhGroup(service.id, group.id)
        assertThat(cache.getForService(service.id)?.displayData?.openingHours).isEqualTo("09:00-11:00")

        serviceService.removeOhGroup(service.id)
        assertThat(cache.getForService(service.id)?.displayData)
            .isEqualTo(OpeningHoursEvaluator.DEFAULT_DISPLAY_DATA)
    }

    @Test
    fun `deleteByYear rebuilds the cache once regardless of how many rules are deleted`() {
        val rules = (1..3).map { ruleService.upsert(unique("old-rule"), "01.0$it.2020 ? ? 08:00-16:00", null, null) }
        Mockito.clearInvocations(cache)

        val deleted = ruleService.deleteByYear(2020)

        assertThat(deleted.map { it.id }).containsAll(rules.map { it.id })
        Mockito.verify(cache, Mockito.times(1)).populate()
    }

    @Test
    fun `several mutations in one transaction rebuild the cache once after commit`() {
        val rule = ruleService.upsert(unique("rule"), "??.??.???? ? ? 10:00-12:00", null, null)
        Mockito.clearInvocations(cache)

        val serviceId = TransactionTemplate(txManager).execute {
            val group = groupService.save(unique("group"), listOf(rule.id))
            val service = serviceService.save(unique("service"), ServiceType.TJENESTE)
            serviceService.setOhGroup(service.id, group.id)
            Mockito.verify(cache, Mockito.never()).populate()
            service.id
        }

        Mockito.verify(cache, Mockito.times(1)).populate()
        assertThat(cache.getForService(serviceId)?.displayData?.openingHours).isEqualTo("10:00-12:00")
    }

    @Test
    fun `nested REQUIRES_NEW transaction rebuilds on its own commit even if the outer one rolls back`() {
        val tx = TransactionTemplate(txManager)
        val inner = TransactionTemplate(txManager).apply {
            propagationBehavior = TransactionDefinition.PROPAGATION_REQUIRES_NEW
        }
        var committedId: UUID? = null
        var rolledBackId: UUID? = null
        Mockito.clearInvocations(cache)

        tx.executeWithoutResult { status ->
            rolledBackId = serviceService.save(unique("outer"), ServiceType.TJENESTE).id
            committedId = inner.execute { serviceService.save(unique("inner"), ServiceType.TJENESTE).id }
            Mockito.verify(cache, Mockito.times(1)).populate()
            status.setRollbackOnly()
        }

        Mockito.verify(cache, Mockito.times(1)).populate()
        assertThat(cache.getForService(requireNotNull(committedId))).isNotNull()
        assertThat(cache.getForService(requireNotNull(rolledBackId))).isNull()
    }
}
