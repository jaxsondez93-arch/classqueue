export const reportLock = "classqueue-report";
export const isSyncPending = notice => notice === "syncing" || notice === "cancelling" || notice === "saving";

export function mergeReports({ ids, snapshot }, previous) {
  if (!previous || ids.length === snapshot.courses.length) return snapshot;

  const courses = new Map(snapshot.courses.map(course => [course.courseId, course]));
  const retained = new Set(ids.filter(id => !courses.has(id)));
  for (const course of previous.courses) {
    if (retained.has(course.courseId)) courses.set(course.courseId, course);
  }
  const assignments = [...snapshot.assignments];
  for (const entry of previous.assignments) {
    if (retained.has(entry.courseId)) assignments.push(entry);
  }
  return {
    courses: ids.map(id => courses.get(id)).filter(Boolean),
    assignments,
    pending: snapshot.pending,
  };
}
