export const DEFAULT_NOTIFICATION_PREFERENCES = {
  workout_new: true,
  workout_reminder: true,
  activity_synced: true,
  session_reviewed: true,
  coach_feedback: true,
  new_message: true,
  workout_changed: true,
  plan_updated: true,
  appointment_reminder: true,
  wellness_reminder: true,
  sync_failed: true,
  goal_reminder: true,
  athlete_completed: true,
  pending_review: true,
  athlete_skipped: true,
  athlete_wellness: true,
  athlete_sync_failed: true,
  athlete_goal_updated: true,
  athlete_workout_changed: true,
  community_updates: true,
}

export const NOTIFICATION_PREFERENCES = {
  athlete: [
    ['workout_new', 'push.pref.workoutNew'],
    ['workout_reminder', 'push.pref.workoutReminder'],
    ['activity_synced', 'push.pref.activitySynced'],
    ['session_reviewed', 'push.pref.sessionReviewed'],
    ['coach_feedback', 'push.pref.coachFeedback'],
    ['new_message', 'push.pref.newMessage'],
    ['workout_changed', 'push.pref.workoutChanged'],
    ['plan_updated', 'push.pref.planUpdated'],
    ['appointment_reminder', 'push.pref.appointmentReminder'],
    ['wellness_reminder', 'push.pref.wellnessReminder'],
    ['sync_failed', 'push.pref.syncFailed'],
    ['goal_reminder', 'push.pref.goalReminder'],
    ['community_updates', 'push.pref.communityUpdates'],
  ],
  coach: [
    ['athlete_completed', 'push.pref.athleteCompleted'],
    ['pending_review', 'push.pref.pendingReview'],
    ['activity_synced', 'push.pref.coachActivitySynced'],
    ['new_message', 'push.pref.newMessage'],
    ['athlete_skipped', 'push.pref.athleteSkipped'],
    ['athlete_wellness', 'push.pref.athleteWellness'],
    ['athlete_sync_failed', 'push.pref.athleteSyncFailed'],
    ['appointment_reminder', 'push.pref.appointmentReminder'],
    ['athlete_goal_updated', 'push.pref.athleteGoalUpdated'],
    ['athlete_workout_changed', 'push.pref.athleteWorkoutChanged'],
    ['community_updates', 'push.pref.communityUpdates'],
  ],
}

export function normalizeNotificationPreferences(value) {
  return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(value && typeof value === 'object' ? value : {}) }
}
