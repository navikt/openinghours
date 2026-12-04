package no.nav.openinghours.dailycache

import no.nav.openinghours.evaluator.OpeningHoursEvaluator
import no.nav.openinghours.model.db.ServiceType
import no.nav.openinghours.service.OhGroupService
import no.nav.openinghours.service.RuleService
import no.nav.openinghours.service.ServiceService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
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
    }

    @Autowired lateinit var cache: OpeningHoursDailyCache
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
}
