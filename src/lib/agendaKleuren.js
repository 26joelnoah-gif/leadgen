// v165: vaste kleur per persoon als je meerdere agenda's over elkaar zet.
// Volgorde = volgorde van de accountmanagerlijst, dus iemand houdt zijn kleur.
export const AGENDA_KLEUREN = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EF4444', '#06B6D4', '#EC4899', '#84CC16', '#F97316', '#6366F1']

export function kleurVoor(index) {
  return AGENDA_KLEUREN[((index % AGENDA_KLEUREN.length) + AGENDA_KLEUREN.length) % AGENDA_KLEUREN.length]
}
