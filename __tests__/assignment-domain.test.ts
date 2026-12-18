import {
  filterAssignments,
  isAssignmentOverdue,
  summarizeAssignments,
} from '@/domain/assignments';
import type { Assignment } from '@/repositories/assignment-repository';

const now = new Date('2026-12-16T12:00:00.000Z');

const assignments: Assignment[] = [
  {
    id: 'overdue',
    courseId: 'course',
    title: 'Overdue',
    description: null,
    dueAt: '2026-12-15T12:00:00.000Z',
    status: 'todo',
    priority: 'high',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'upcoming',
    courseId: 'course',
    title: 'Upcoming',
    description: null,
    dueAt: '2026-12-18T12:00:00.000Z',
    status: 'in_progress',
    priority: 'medium',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'completed-overdue',
    courseId: 'course',
    title: 'Completed',
    description: null,
    dueAt: '2026-12-14T12:00:00.000Z',
    status: 'completed',
    priority: 'low',
    createdAt: '',
    updatedAt: '',
  },
];

describe('assignment domain logic', () => {
  it('filters pending, completed, and overdue records without marking completed work overdue', () => {
    expect(filterAssignments(assignments, 'all', now)).toEqual(assignments);
    expect(filterAssignments(assignments, 'pending', now).map(({ id }) => id)).toEqual([
      'overdue',
      'upcoming',
    ]);
    expect(filterAssignments(assignments, 'completed', now).map(({ id }) => id)).toEqual([
      'completed-overdue',
    ]);
    expect(filterAssignments(assignments, 'overdue', now).map(({ id }) => id)).toEqual([
      'overdue',
    ]);
    expect(isAssignmentOverdue(assignments[2]!, now)).toBe(false);
  });

  it('summarizes pending, completed, and overdue assignments', () => {
    expect(summarizeAssignments(assignments, now)).toEqual({
      pending: 2,
      completed: 1,
      overdue: 1,
    });
  });
});
