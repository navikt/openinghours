package no.nav.openinghours.dailycache

import org.slf4j.LoggerFactory
import org.springframework.context.event.EventListener
import org.springframework.stereotype.Component
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager

@Component
class OpeningHoursDailyCacheInvalidator(
    private val cache: OpeningHoursDailyCache,
) {
    private val log = LoggerFactory.getLogger(OpeningHoursDailyCacheInvalidator::class.java)

    // Runs synchronously so the HTTP response is only sent once /daily reflects the change.
    @EventListener
    fun onOpeningHoursChanged(event: OpeningHoursChangedEvent) {
        if (!TransactionSynchronizationManager.isSynchronizationActive() ||
            !TransactionSynchronizationManager.isActualTransactionActive()
        ) {
            rebuild(listOf(event.reason))
            return
        }
        val pending = TransactionSynchronizationManager.getSynchronizations()
            .filterIsInstance<PendingRebuild>()
            .firstOrNull { it.owner === this }
        if (pending != null) {
            pending.reasons += event.reason
        } else {
            TransactionSynchronizationManager.registerSynchronization(PendingRebuild(this, mutableListOf(event.reason)))
        }
    }

    private fun rebuild(reasons: List<String>) {
        try {
            cache.populate()
            log.info("Refreshed daily cache after {} change(s) reasons={}", reasons.size, reasons.distinct())
        } catch (e: Exception) {
            log.error("Daily cache refresh failed after change(s) reasons={} msg={}", reasons.distinct(), e.message, e)
        }
    }

    private class PendingRebuild(
        val owner: OpeningHoursDailyCacheInvalidator,
        val reasons: MutableList<String>,
    ) : TransactionSynchronization {
        override fun afterCommit() = owner.rebuild(reasons)
    }
}
