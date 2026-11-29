import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Cloud Tasks must stay lazy: constructing TasksService or asking isEnabled()
 * must never instantiate a client, or the credential-free test suite breaks.
 */
const { mockConfig, FakeClient, client } = vi.hoisted(() => {
  const client = {
    queuePath: vi.fn().mockReturnValue('projects/project/locations/location/queues/queue'),
    createTask: vi.fn().mockResolvedValue({}),
  };
  const FakeClient = vi.fn(function FakeClientCtor() {
    return client;
  });
  const mockConfig = {
    TASKS_ENABLED: true,
    GCP_PROJECT: 'project',
    TASKS_LOCATION: 'location',
    TASKS_QUEUE: 'queue',
    SERVICE_URL: 'https://svc.example',
    TASK_SECRET: 'shared-secret',
  };
  return { mockConfig, FakeClient, client };
});

vi.mock('@google-cloud/tasks', () => ({ CloudTasksClient: FakeClient }));
vi.mock('../src/Config/AppConfig.js', () => ({ default: mockConfig }));

import TasksService from '../src/Services/tasks.service.js';

const taskRequest = () => client.createTask.mock.calls[0][0].task.httpRequest;

beforeEach(() => {
  FakeClient.mockClear();
  client.queuePath.mockClear();
  client.createTask.mockClear();
  mockConfig.TASKS_ENABLED = true;
  mockConfig.SERVICE_URL = 'https://svc.example';
  mockConfig.TASK_SECRET = 'shared-secret';
});

describe('TasksService laziness', () => {
  it('does not construct a client on construction or isEnabled()', () => {
    const service = new TasksService();
    expect(service.isEnabled()).toBe(true);
    expect(FakeClient).not.toHaveBeenCalled();
  });

  it('constructs exactly one client across repeated enqueues', async () => {
    const service = new TasksService();
    await service.enqueueRun('job-1');
    await service.enqueueRun('job-2');
    expect(FakeClient).toHaveBeenCalledTimes(1);
  });

  it('isEnabled tracks AppConfig.TASKS_ENABLED', () => {
    const service = new TasksService();
    expect(service.isEnabled()).toBe(true);
    mockConfig.TASKS_ENABLED = false;
    expect(service.isEnabled()).toBe(false);
  });
});

describe('enqueueRun request', () => {
  it.each([
    ['a plain URL', 'https://svc.example'],
    ['one trailing slash', 'https://svc.example/'],
    ['several trailing slashes', 'https://svc.example///'],
  ])('builds a single-slash internal URL for %s', async (_label, base) => {
    mockConfig.SERVICE_URL = base;
    await new TasksService().enqueueRun('job-1');
    expect(taskRequest().url).toBe('https://svc.example/api/v1/internal/run');
    expect(taskRequest().url).not.toContain('//api');
  });

  it('decodes to the job id body', async () => {
    await new TasksService().enqueueRun('job-42');
    expect(JSON.parse(Buffer.from(taskRequest().body, 'base64').toString('utf8'))).toEqual({
      jobId: 'job-42',
    });
  });

  it('sets the shared secret, POST method and JSON content type', async () => {
    await new TasksService().enqueueRun('job-1');
    expect(taskRequest()).toMatchObject({
      httpMethod: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ditto-Task-Secret': 'shared-secret',
      },
    });
  });

  it('passes project, location and queue to queuePath in that order', async () => {
    await new TasksService().enqueueRun('job-1');
    expect(client.queuePath).toHaveBeenCalledExactlyOnceWith('project', 'location', 'queue');
  });
});
