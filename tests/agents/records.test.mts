import assert from 'node:assert/strict';
import path from 'node:path';
import {describe, it} from 'node:test';
import {findRoot} from '../../scripts/agents/settings.mts';
import {Backlog} from '../../scripts/agents/sprint/backlog.mts';
import {RecordCheck} from '../../scripts/agents/sprint/record-check.mts';
import {SprintRecord} from '../../scripts/agents/sprint/sprint-record.mts';
import {loadSprintSettings} from '../../scripts/agents/sprint/sprint-settings.mts';

describe("this repository's sprint records", () => {
  const root = findRoot(import.meta.dirname);
  const settings = loadSprintSettings(root);

  it('keep their format', () => {
    assert.deepEqual(RecordCheck.problems(root, settings), []);
  });

  it('keep a template that a draft of its own values writes again', () => {
    const template = SprintRecord.read(path.join(root, settings.records, '_template.md'), settings);
    assert.ok(template.window);
    assert.equal(
      SprintRecord.draft({number: template.number, goal: template.goal, window: template.window, share: template.share, onePercent: template.onePercent, budget: template.budget, runSizes: template.runSizes, items: template.items}, settings),
      template.record.text,
    );
    assert.equal(template.share, settings.share);
    assert.deepEqual([...template.runSizes.keys()].sort(), RecordCheck.types(root, settings).sort());
  });

  it('keep a backlog that writes itself again', () => {
    const backlog = Backlog.read(path.join(root, settings.records, 'backlog.md'), settings);
    assert.equal(backlog.without([]), backlog.record.text);
  });
});
