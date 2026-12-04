package no.nav.openinghours.service

import no.nav.openinghours.dailycache.OpeningHoursChangedEvent
import no.nav.openinghours.model.db.Rule
import no.nav.openinghours.model.db.RuleRepository
import no.nav.openinghours.validator.RuleExpiry
import no.nav.openinghours.validator.RuleValidator
import org.hibernate.exception.ConstraintViolationException
import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.sql.SQLException
import java.time.Clock
import java.time.LocalDate
import java.util.*
import no.nav.openinghours.model.db.OhGroup
import no.nav.openinghours.model.db.OhGroupRepository
import org.springframework.context.ApplicationEventPublisher
import org.springframework.dao.DataIntegrityViolationException

@Service
class RuleService(
    private val repo: RuleRepository,
    private val ohGroupRepo: OhGroupRepository,
    private val validator: RuleValidator,
    private val clock: Clock,
    private val events: ApplicationEventPublisher
) {
    private val log = LoggerFactory.getLogger(RuleService::class.java)
    private val ruleNameUniqueConstraint = "uq_rule_name"
    private val uniqueConstraintViolationSqlState = "23505"

    companion object {
        /** Rules must be anchored to a year at least this many years in the past to be deletable as outdated. */
        const val MIN_YEARS_BEFORE_DELETION = 3
    }

    @Transactional
    fun upsert(
        name: String,
        rule: String,
        header: String?,
        text: String?,
        onlyShowForNavEmployees: Boolean = false,
        unstableOpeningHours: Boolean = false
    ): Rule {
        return try {
            if (name.isBlank()) {
                throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Name must not be blank")
            }
            if (rule.isBlank()) {
                throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Rule must not be blank")
            }
            if (!validator.isAValidRule(rule)) {
                throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid rule format")
            }

            val entity = repo.findByName(name)
                ?.apply {
                    this.rule = rule
                    this.header = header
                    this.text = text
                    this.onlyShowForNavEmployees = onlyShowForNavEmployees
                    this.unstableOpeningHours = unstableOpeningHours
                    // redDay is intentionally NOT updated here — it is a legacy per-rule flag.
                    // Public-holiday redDay is computed at read time (QueryController / DailyCache),
                    // and existing persisted values must not be silently cleared on upsert.
                }
                ?: Rule.create(
                    UUID.randomUUID(),
                    name,
                    rule,
                    header,
                    text,
                    onlyShowForNavEmployees,
                    redDay = false,
                    unstableOpeningHours = unstableOpeningHours
                )

            repo.saveAndFlush(entity).also {
                log.info("Successfully upserted opening hours rule with name={}", name)
                events.publishEvent(OpeningHoursChangedEvent("rule upserted"))
            }
        } catch (e: ResponseStatusException) {
            throw e
        } catch (e: DataIntegrityViolationException) {
            if (isRuleNameConflict(e)) {
                throw ResponseStatusException(HttpStatus.CONFLICT, "Rule with name '$name' already exists")
            }
            log.error("Upsert opening hours integrity violation name={} msg={}", name, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Upsert opening hours: ${e.message}", e)
        } catch (e: Exception) {
            log.error("Upsert opening hours failed name={} msg={}", name, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Upsert opening hours: ${e.message}", e)
        }
    }

    fun get(id: UUID): Rule =
        try {
            repo.findById(id).orElseThrow {
                ResponseStatusException(HttpStatus.NOT_FOUND, "Rule not found: $id")
            }
        } catch (e: ResponseStatusException) {
            throw e
        } catch (e: Exception) {
            log.error("Fetch rule failed id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Fetch rule: ${e.message}", e)
        }

    fun getAll(): List<Rule> =
        try {
            repo.findAll() // Returns List<Rule>
        } catch (e: Exception) {
            log.error("Fetch all opening hours failed msg={}", e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Fetch all opening hours: ${e.message}", e)
        }

    fun getGroupsByRuleId(ruleId: UUID): List<OhGroup> =
        try {
            if (!repo.existsById(ruleId)) {
                throw ResponseStatusException(HttpStatus.NOT_FOUND, "Rule not found: $ruleId")
            }
            ohGroupRepo.findAllReferencing(ruleId.toString())
        } catch (e: ResponseStatusException) {
            throw e
        } catch (e: Exception) {
            log.error("Fetch groups for rule failed ruleId={} msg={}", ruleId, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Fetch groups for rule: ${e.message}", e)
        }

    @Transactional
    fun delete(id: UUID): Boolean {
        return try {
            if (!repo.existsById(id)) return false
            val idStr = id.toString()
            val affected = ohGroupRepo.findAllReferencing(idStr)

            affected.forEach { parent ->
                parent.ruleGroupIds = parent.ruleGroupIds
                    ?.filter { it != idStr }
                    ?.toTypedArray()
                    ?.ifEmpty { null }
            }

            ohGroupRepo.saveAll(affected)
            repo.deleteById(id)

            log.info("Deleted rule id={} and removed from {} parent group(s)", id, affected.size)
            events.publishEvent(OpeningHoursChangedEvent("rule deleted"))
            true
        } catch (e: Exception) {
            log.error("Delete opening hours failed id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Delete opening hours: ${e.message}", e)
        }
    }

    @Transactional
    fun update(
        id: UUID,
        name: String?,
        rule: String?,
        header: String?,
        text: String?,
        onlyShowForNavEmployees: Boolean? = null,
        unstableOpeningHours: Boolean? = null
    ): Rule {
        return try {
            val entity = repo.findById(id).orElseThrow {
                ResponseStatusException(HttpStatus.NOT_FOUND, "Rule not found: $id")
            }.apply {
                if (!name.isNullOrBlank()) this.name = name
                if (!rule.isNullOrBlank()) {
                    if (!validator.isAValidRule(rule)) {
                        throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid rule format")
                    }
                    this.rule = rule
                }
                if (header != null) this.header = header
                if (text != null) this.text = text
                this.onlyShowForNavEmployees = onlyShowForNavEmployees ?: this.onlyShowForNavEmployees
                this.unstableOpeningHours = unstableOpeningHours ?: this.unstableOpeningHours
                // redDay is not updated through this API; public-holiday redDay is computed at read time.
            }

            repo.saveAndFlush(entity).also {
                events.publishEvent(OpeningHoursChangedEvent("rule updated"))
            }
        } catch (e: ResponseStatusException) {
            throw e // Preserve the original HTTP status
        } catch (e: DataIntegrityViolationException) {
            if (isRuleNameConflict(e)) {
                val conflictMessage = if (name != null) {
                    "Rule with name '$name' already exists"
                } else {
                    "Rule with id '$id' has a name that conflicts with an existing rule"
                }
                throw ResponseStatusException(HttpStatus.CONFLICT, conflictMessage)
            }
            log.error("Update opening hours integrity violation id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Update opening hours: ${e.message}", e)
        } catch (e: Exception) {
            log.error("Update opening hours failed id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Update opening hours: ${e.message}", e)
        }

    }

    /**
     * Rules anchored to [year]. Throws 400 unless [year] is at least three years in the past:
     * anything more recent is not considered outdated enough to delete.
     */
    fun findByYear(year: Int): List<Rule> {
        requireDeletableYear(year)
        return getAll().filter { RuleExpiry.belongsToYear(it.rule, year) }
    }

    @Transactional
    fun deleteByYear(year: Int): List<Rule> {
        val outdated = findByYear(year)
        // Reuses delete() so each rule id is also stripped from every referencing group's array.
        outdated.forEach { delete(it.id) }
        log.info("Deleted {} rule(s) from year {}", outdated.size, year)
        return outdated
    }

    /**
     * Guards the year selection at the service layer, so no caller can reach the delete path with
     * a year that is not yet at least [MIN_YEARS_BEFORE_DELETION] years old, however the endpoint
     * is invoked.
     */
    private fun requireDeletableYear(year: Int) {
        if (year !in RuleExpiry.SUPPORTED_YEARS) {
            throw ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "year must be a four-digit year in ${RuleExpiry.SUPPORTED_YEARS.first}..${RuleExpiry.SUPPORTED_YEARS.last}, got $year"
            )
        }
        val currentYear = LocalDate.now(clock).year
        val oldestDeletableYear = currentYear - MIN_YEARS_BEFORE_DELETION
        if (year > oldestDeletableYear) {
            throw ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Rules must be at least $MIN_YEARS_BEFORE_DELETION years old to be deleted as outdated, " +
                    "got $year (current year is $currentYear)"
            )
        }
    }

    private fun isRuleNameConflict(exception: DataIntegrityViolationException): Boolean {
        var current: Throwable? = exception
        while (current != null) {
            if (current is ConstraintViolationException && current.constraintName == ruleNameUniqueConstraint) {
                return true
            }
            if (current is SQLException &&
                current.sqlState == uniqueConstraintViolationSqlState &&
                current.message?.contains(ruleNameUniqueConstraint) == true
            ) {
                return true
            }
            current = current.cause
        }
        return false
    }


}
