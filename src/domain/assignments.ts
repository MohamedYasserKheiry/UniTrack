import type { Assignment } from '@/repositories/assignment-repository';

export type AssignmentListFilter = 'all' | 'pending' | 'completed' | 'overdue';

export type AssignmentSummary = {
  pending: number;
  completed: number;
  overdue: number;
};

export function isAssignmentOverdue(assignment: Assignment, now = new Date()): boolean {
  return assignment.status !== 'completed' && Date.parse(assignment.dueAt) < now.getTime();
}

export function filterAssignments(
  assignments: Assignment[],
  filter: AssignmentListFilter,
  now = new Date()
): Assignment[] {
  switch (filter) {
    case 'pending':
      return assignments.filter((assignment) => assignment.status !== 'completed');
    case 'completed':
      return assignments.filter((assignment) => assignment.status === 'completed');
    case 'overdue':
      return assignments.filter((assignment) => isAssignmentOverdue(assignment, now));
    case 'all':
      return assignments;
  }
}

export function summarizeAssignments(
  assignments: Assignment[],
  now = new Date()
): AssignmentSummary {
  const pending = assignments.filter((assignment) => assignment.status !== 'completed');
  return {
    pending: pending.length,
    completed: assignments.length - pending.length,
    overdue: pending.filter((assignment) => isAssignmentOverdue(assignment, now)).length,
  };
}
