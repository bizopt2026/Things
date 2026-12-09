import * as core from '../src/index';
const names = ['todayIn', 'deadlineState', 'deadlineDate', 'effectiveWhen', 'isInbox', 'isToday', 'isEvening', 'isAnytime',
  'isSomeday', 'logbook', 'buildToday', 'buildUpcoming', 'findDateToken', 'findTimeToken', 'parseQuickEntry',
  'nextTodoOccurrence', 'expandEventOccurrences', 'newBlock', 'applyBlockToTodo', 'shouldMarkBusy', 'busyPayload',
  'defaultDeadlineReminder', 'nextRepeatDate', 'dueProjects', 'tagAndDescendants', 'effectiveTagIds', 'todoHasTag', 'canParent', 'tagForShortcut'] as const;
test.each(names)('%s is exported', (n) => expect(typeof (core as Record<string, unknown>)[n]).toBe('function'));
