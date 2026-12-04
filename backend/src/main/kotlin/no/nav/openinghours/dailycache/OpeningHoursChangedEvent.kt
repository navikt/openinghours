package no.nav.openinghours.dailycache

/** Published when services, groups, rules or their links change, so the daily cache can be rebuilt after commit. */
data class OpeningHoursChangedEvent(val reason: String)
