import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {alertCoordinator} from '../runtime';
import {ALERTS_TASK} from '../task';

export async function runAlertsTask(): Promise<BackgroundTask.BackgroundTaskResult> {
  try {
    await alertCoordinator().check();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    reportOperation('alerts.check', 'unknown', {error});
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
}

TaskManager.defineTask(ALERTS_TASK, runAlertsTask);
