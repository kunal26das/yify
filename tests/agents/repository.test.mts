import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {guidanceProblems, guidanceSettings} from '../../scripts/agents/guidance.mts';
import {renderedProblems} from '../../scripts/agents/rendered.mts';
import {findRoot, readProfile} from '../../scripts/agents/settings.mts';

describe('this repository', () => {
  const root = findRoot(import.meta.dirname);

  it('keeps its agent guidance consistent', () => {
    assert.deepEqual(guidanceProblems(root, guidanceSettings(readProfile(root))), []);
  });

  it('keeps what the kit rendered as the kit wrote it', () => {
    assert.deepEqual(renderedProblems(root), []);
  });
});
