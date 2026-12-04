package no.nav.openinghours.service

import no.nav.openinghours.dailycache.OpeningHoursChangedEvent
import no.nav.openinghours.evaluator.OpeningHoursTreeResolver
import no.nav.openinghours.evaluator.ResolvedGroup
import no.nav.openinghours.model.db.ActivityRepository
import no.nav.openinghours.model.db.OhGroupRepository
import no.nav.openinghours.model.db.Service
import no.nav.openinghours.model.db.ServiceRepository
import no.nav.openinghours.model.db.ServiceType
import no.nav.openinghours.slack.AddedService
import no.nav.openinghours.slack.ServiceAddedSource
import no.nav.openinghours.slack.ServicesAddedEvent
import org.slf4j.LoggerFactory
import org.springframework.context.ApplicationEventPublisher
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service as SpringService
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.util.UUID
import org.springframework.dao.IncorrectResultSizeDataAccessException

/** Pairs a service's display name with its resolved opening-hours group (null = no group linked). */
data class ServiceNameAndGroup(val name: String, val group: ResolvedGroup?)

@SpringService
class ServiceService(
    private val repo: ServiceRepository,
    private val ohGroupRepo: OhGroupRepository,
    private val activityRepo: ActivityRepository,
    private val resolver: OpeningHoursTreeResolver,
    private val events: ApplicationEventPublisher
) {
    private val log = LoggerFactory.getLogger(ServiceService::class.java)

    @Transactional
    fun save(
            name: String,
            type: ServiceType,
            team: String? = null,
            monitorlink: String? = null,
            logglink: String? = null,
            description: String? = null,
            ohGroupId: UUID? = null
    ): Service {
        if (name.isBlank()) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Name must not be blank")
        if (repo.findByNameAndType(name, type) != null) {
            throw ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Service with name '$name' and type '$type' already exists"
            )
        }
        validateOhGroup(ohGroupId)

        return try {
            val saved = repo.saveAndFlush(Service.create(name = name, type = type, team = team?.trim().orEmpty(),
                    monitorlink = monitorlink, logglink = logglink, description = description))
            ohGroupId?.let { repo.linkOhGroup(saved.id, it) }
            log.info("Saved service name={} type={}", name, type)
            events.publishEvent(OpeningHoursChangedEvent("service created"))
            events.publishEvent(ServicesAddedEvent(
                listOf(AddedService(saved.id, saved.name, saved.type, saved.team)),
                ServiceAddedSource.API
            ))
            saved
        } catch (_: DataIntegrityViolationException) {
            throw ResponseStatusException(HttpStatus.CONFLICT, "Service with name '$name' and type '$type' already exists")
        } catch (e: ResponseStatusException) {
            throw e
        } catch (e: Exception) {
            log.error("Save service failed name={} msg={}", name, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Save service: ${e.message}", e)
        }
    }

    fun get(id: UUID): Service =
            repo.findById(id).orElseThrow {
        ResponseStatusException(HttpStatus.NOT_FOUND, "Service not found: $id")
    }

    fun getAll(): List<Service> =
            try { repo.findAll() }
        catch (e: Exception) {
        log.error("Fetch all services failed msg={}", e.message, e)
        throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to fetch services", e)
    }

    fun getAllByType(type: ServiceType): List<Service> = repo.findAllByType(type)

    @Transactional
    fun update(
            id: UUID,
            name: String?,
            type: ServiceType?,
            team: String?,
            monitorlink: String?,
            logglink: String?,
            description: String?,
            ohGroupId: UUID?
    ): Service {
        val service = repo.findById(id).orElseThrow {
            ResponseStatusException(HttpStatus.NOT_FOUND, "Service not found: $id")
        }

        if (!name.isNullOrBlank()) service.name = name
        if (type != null) service.type = type
        if (team != null) service.team = team.trim()
        if (monitorlink != null) service.monitorlink = monitorlink
        if (logglink != null) service.logglink = logglink
        if (description != null) service.description = description

        // Enforce unique (name, type) on update
        try {
            repo.findByNameAndType(service.name, service.type)?.let {
                if (it.id != id) throw ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Service with name '${service.name}' and type '${service.type}' already exists"
                )
            }
        } catch (_: IncorrectResultSizeDataAccessException) {
            throw ResponseStatusException(
                HttpStatus.CONFLICT,
                "Service with name '${service.name}' and type '${service.type}' already exists"
            )
        } catch (_: DataIntegrityViolationException) {
            throw ResponseStatusException(
                HttpStatus.CONFLICT,
                "Service with name '${service.name}' and type '${service.type}' already exists"
            )
        }

        if (ohGroupId != null) {
            validateOhGroup(ohGroupId)
            repo.deleteServiceGroupLinks(id)
            repo.linkOhGroup(id, ohGroupId)
        }

        return try {
            repo.saveAndFlush(service).also {
                log.info("Updated service id={}", id)
                events.publishEvent(OpeningHoursChangedEvent("service updated"))
            }
        } catch (_: DataIntegrityViolationException) {
            throw ResponseStatusException(HttpStatus.CONFLICT, "Service '${service.name}' already exists")
        } catch (e: Exception) {
            log.error("Update service failed id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Update service: ${e.message}", e)
        }
    }

    @Transactional
    fun delete(id: UUID): Boolean {
        if (!repo.existsById(id)) return false
        return try {
            repo.deleteServiceGroupLinks(id)
            // Activities shared with other services keep running for them; their link to this
            // service is removed by the FK cascade. Activities covering only this service go away.
            val removedActivities = activityRepo.deleteActivitiesOnlyLinkedTo(id)
            repo.deleteById(id)
            log.info("Deleted service id={} (and {} activit(y/ies) linked only to it)", id, removedActivities)
            events.publishEvent(OpeningHoursChangedEvent("service deleted"))
            true
        } catch (e: DataIntegrityViolationException) {
            log.warn("Delete service blocked by dependent data id={} msg={}", id, e.message, e)
            throw ResponseStatusException(
                HttpStatus.CONFLICT,
                "Cannot delete service $id because it has dependent data",
                e
            )
        } catch (e: Exception) {
            log.error("Delete service failed id={} msg={}", id, e.message, e)
            throw ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Delete service: ${e.message}", e)
        }
    }

    /** Additional: opening-hours-specific helpers */
    fun getOhGroupIdsForService(id: UUID): List<UUID> = repo.findOhGroupIds(id)

    @Transactional
    fun setOhGroup(serviceId: UUID, groupId: UUID) {
        if (!repo.existsById(serviceId))
            throw ResponseStatusException(HttpStatus.NOT_FOUND, "Service not found: $serviceId")
        validateOhGroup(groupId)
        repo.deleteServiceGroupLinks(serviceId)
        repo.linkOhGroup(serviceId, groupId)
        events.publishEvent(OpeningHoursChangedEvent("service group set"))
    }

    @Transactional
    fun removeOhGroup(serviceId: UUID) {
        if (!repo.existsById(serviceId))
            throw ResponseStatusException(HttpStatus.NOT_FOUND, "Service not found: $serviceId")
        repo.deleteServiceGroupLinks(serviceId)
        events.publishEvent(OpeningHoursChangedEvent("service group removed"))
    }

    private fun validateOhGroup(id: UUID?) {
        if (id != null && !ohGroupRepo.existsById(id)) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Opening hours group not found: $id")
        }
    }

    @Transactional(readOnly = true)
    fun getAllServicesWithOpeningHours(): Map<UUID, ResolvedGroup> {
        val resolvedGroupsById = mutableMapOf<UUID, ResolvedGroup>()
        return repo.findAllServiceGroupLinks().associate { link ->
            val serviceId = link.getServiceId()
            val groupId = link.getGroupId()
            serviceId to resolvedGroupsById.getOrPut(groupId) { resolver.resolve(groupId) }
        }
    }

    /**
     * Returns every service in the system paired with its name and resolved opening-hours group.
     * Services that have no linked group have a null ResolvedGroup; callers should fall back
     * to the default display data for those entries.
     */
    @Transactional(readOnly = true)
    fun getAllServicesForCache(): Map<UUID, ServiceNameAndGroup> {
        val resolvedGroupsById = mutableMapOf<UUID, ResolvedGroup>()
        val serviceToGroup = repo.findAllServiceGroupLinks().associate { link ->
            link.getServiceId() to resolvedGroupsById.getOrPut(link.getGroupId()) { resolver.resolve(link.getGroupId()) }
        }
        return repo.findAll().associate { it.id to ServiceNameAndGroup(it.name, serviceToGroup[it.id]) }
    }

    fun getResolvedOhGroupForService(serviceId: UUID): ResolvedGroup? {
        val groupIds = repo.findOhGroupIds(serviceId)
        return groupIds.firstOrNull()?.let { resolver.resolve(it) }
    }
}