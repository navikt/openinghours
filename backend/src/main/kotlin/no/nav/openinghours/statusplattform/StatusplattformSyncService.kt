package no.nav.openinghours.statusplattform

import no.nav.openinghours.dailycache.OpeningHoursDailyCache
import no.nav.openinghours.model.db.ServiceRepository
import no.nav.openinghours.slack.AddedService
import no.nav.openinghours.slack.ServiceAddedSource
import no.nav.openinghours.slack.ServicesAddedEvent
import org.slf4j.LoggerFactory
import org.springframework.context.ApplicationEventPublisher
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate

data class SyncResult(
    val fetched: Int,
    val inserted: Int,
    val skippedExisting: Int,
    val skippedInvalid: Int
)

@Service
class StatusplattformSyncService(
    private val client: StatusplattformClient,
    private val repo: ServiceRepository,
    private val cache: OpeningHoursDailyCache,
    private val events: ApplicationEventPublisher,
    transactionManager: PlatformTransactionManager
) {
    private val log = LoggerFactory.getLogger(StatusplattformSyncService::class.java)
    private val transactionTemplate = TransactionTemplate(transactionManager)

    companion object {
        const val NAME_MAX = 100
        const val TEAM_MAX = 100
        const val UNKNOWN_TEAM = "ukjent"
    }

    @Synchronized
    fun sync(): SyncResult {
        val remote = client.fetchAll()
        val result = transactionTemplate.execute {
            insertRemoteServices(remote)
        }

        log.info("Statusplattform sync finished {}", result)
        cache.populate()
        return result
    }

    private fun insertRemoteServices(remote: List<StatusplattformService>): SyncResult {
        val added = mutableListOf<AddedService>()
        var invalid = 0

        remote.forEach { (type, dto) ->
            val id = dto.id
            val name = dto.name?.trim()
            if (id == null || name.isNullOrEmpty() || name.length > NAME_MAX) {
                log.warn("Skipping invalid Statusplattform service id={} name={} type={}", id, dto.name, type)
                invalid++
                return@forEach
            }
            val team = dto.team?.trim().takeUnless { it.isNullOrEmpty() }?.take(TEAM_MAX) ?: UNKNOWN_TEAM

            if (repo.insertIfAbsent(id, name, type.name, team) > 0) {
                log.info("Added service from Statusplattform id={} name={} type={}", id, name, type)
                added += AddedService(id, name, type, team)
            }
        }

        if (added.isNotEmpty()) {
            events.publishEvent(ServicesAddedEvent(added, ServiceAddedSource.STATUSPLATTFORM_SYNC))
        }
        val inserted = added.size
        return SyncResult(
            fetched = remote.size,
            inserted = inserted,
            skippedExisting = remote.size - inserted - invalid,
            skippedInvalid = invalid
        )
    }
}
