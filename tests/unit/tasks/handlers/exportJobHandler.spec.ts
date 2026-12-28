/* eslint-disable jest/expect-expect -- assertions live in the expectFailedWithCallback / expectOnlyJobStatus helpers */
import { OperationStatus } from '@map-colonies/mc-priority-queue';
import type { ITaskResponse } from '@map-colonies/mc-priority-queue';
import { jsLogger, type Logger } from '@map-colonies/js-logger';
import { ExportFinalizeType } from '@map-colonies/raster-shared';
import { ExportJobHandler } from '../../../../src/tasks/handlers/export/exportHandler';
import { getExportJobMock, getTaskMock } from '../../../mocks/jobMocks';
import { mockJobManager } from '../../../mocks/mockJobManager';
import { registerDefaultConfig, clear as clearConfig, configMock, setValue } from '../../../mocks/configMock';

describe('ExportJobHandler', () => {
  let logger: Logger;
  let warnSpy: jest.SpyInstance;
  const job = getExportJobMock();

  const errorCallbackTask = {
    parameters: { callbacksSent: false, type: ExportFinalizeType.Error_Callback },
    type: 'finalize',
    blockDuplication: false,
  };

  const expectFailedWithCallback = (): void => {
    expect(mockJobManager.createTaskForJob).toHaveBeenCalledTimes(1);
    expect(mockJobManager.createTaskForJob).toHaveBeenCalledWith(job.id, errorCallbackTask);
    expect(mockJobManager.updateJob).toHaveBeenCalledTimes(1);
    expect(mockJobManager.updateJob).toHaveBeenCalledWith(job.id, { status: OperationStatus.FAILED, reason: 'some reason' });
  };

  const expectOnlyJobStatus = (status: OperationStatus): void => {
    expect(mockJobManager.createTaskForJob).not.toHaveBeenCalled();
    expect(mockJobManager.updateJob).toHaveBeenCalledTimes(1);
    expect(mockJobManager.updateJob).toHaveBeenCalledWith(job.id, { status, reason: 'some reason' });
  };

  const failedTask = (type: string): ITaskResponse<unknown> => getTaskMock(job.id, { type, status: OperationStatus.FAILED, reason: 'some reason' });

  const buildHandler = (type: string): ExportJobHandler => new ExportJobHandler(logger, configMock, mockJobManager, job, failedTask(type));

  const hasListWarning = (): boolean =>
    warnSpy.mock.calls.some((call: unknown[]) => {
      const arg = call[0] as { msg?: string } | undefined;
      return typeof arg?.msg === 'string' && arg.msg.includes('exportErrorCallbackTasks');
    });

  beforeAll(async () => {
    logger = await jsLogger({ enabled: false });
  });

  beforeEach(() => {
    registerDefaultConfig();
    mockJobManager.createTaskForJob.mockReset();
    mockJobManager.updateJob.mockReset();
    warnSpy = jest.spyOn(logger, 'warn');
  });

  afterEach(() => {
    clearConfig();
    jest.restoreAllMocks();
  });

  describe('handleFailedTask', () => {
    it.each(['init', 'tilesExporting', 'polygon-parts'])(
      'should fail the job and create an error callback task when a failed %s task is on the list',
      async (type) => {
        setValue('jobDefinitions.suspendingTaskTypes', ['polygon-parts']);

        await buildHandler(type).handleFailedTask();

        expectFailedWithCallback();
      }
    );

    it('should suspend the job when the failed task is only in suspendingTaskTypes', async () => {
      setValue('taskFlowManager.exportErrorCallbackTasks', ['tilesExporting']);
      setValue('jobDefinitions.suspendingTaskTypes', ['polygon-parts']);

      await buildHandler('polygon-parts').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.SUSPENDED);
    });

    it('should only fail the job when the failed task is on neither list', async () => {
      setValue('taskFlowManager.exportErrorCallbackTasks', ['tilesExporting']);
      setValue('jobDefinitions.suspendingTaskTypes', []);

      await buildHandler('init').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.FAILED);
    });

    it('should only fail the job when the list is empty', async () => {
      setValue('taskFlowManager.exportErrorCallbackTasks', []);

      await buildHandler('tilesExporting').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.FAILED);
    });

    it('should never create a finalize task for a failed finalize, and warn, when finalize is on the list', async () => {
      setValue('taskFlowManager.exportErrorCallbackTasks', ['finalize']);

      await buildHandler('finalize').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.FAILED);
      expect(hasListWarning()).toBe(true);
    });

    it('should recognise a renamed finalize type', async () => {
      setValue('jobDefinitions.tasks.finalize', 'finish');
      setValue('taskFlowManager.exportErrorCallbackTasks', ['finish']);

      await buildHandler('finish').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.FAILED);
    });

    it('should fail the job without the list warning when finalize is not on the list', async () => {
      await buildHandler('finalize').handleFailedTask();

      expectOnlyJobStatus(OperationStatus.FAILED);
      expect(hasListWarning()).toBe(false);
    });
  });
});
