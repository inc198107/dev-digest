import { describe, expect, it } from 'vitest';
import { evalTaskLine } from '../src/modules/eval/domain/task.js';
import { taskLine } from '../src/modules/reviews/helpers.js';

describe('eval domain: task line', () => {
  it('SPEC-05 AC-61 the line starts with the frozen title and carries no number or author', () => {
    const line = evalTaskLine('T');
    /** the title is quoted at the start */
    expect(line.startsWith('Review pull request "T". ')).toBe(true);
    /** no PR number or author appears */
    expect(line).not.toMatch(/#\d|\bby\b \w+\./);
  });

  it('SPEC-05 AC-61 the instruction equals the tail of the production taskLine', () => {
    const prod = taskLine({ number: 7, title: 'T', author: 'bob' } as Parameters<
      typeof taskLine
    >[0]);
    const head = 'Review pull request #7 "T" by bob. ';
    /** the production line starts with its own head */
    expect(prod.startsWith(head)).toBe(true);
    /** the eval instruction is word for word the production tail */
    expect(evalTaskLine('T').slice('Review pull request "T". '.length)).toBe(
      prod.slice(head.length),
    );
  });
});
