package no.nav.openinghours.dailycache

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.event.TransactionPhase
import org.springframework.transaction.event.TransactionalEventListener

@Component
class OpeningHoursDailyCacheInvalidator(
    private val cache: OpeningHoursDailyCache,
) {
    private val log = LoggerFactory.getLogger(OpeningHoursDailyCacheInvalidator::class.java)

    // Runs synchronously so the HTTP response is only sent once /daily reflects the change.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    fun onOpeningHoursChanged(event: OpeningHoursChangedEvent) {
        try {
            cache.populate()
            log.info("Refreshed daily cache after change reason={}", event.reason)
        } catch (e: Exception) {
            log.error("Daily cache refresh failed after change reason={} msg={}", event.reason, e.message, e)
        }
    }
}
