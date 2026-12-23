import { expect, it, vi } from 'vitest';
import { onLaunchFiles } from './launchFiles';

it('hands over the files the app was opened with, without those that are gone', async () => {
  type Consumer = Parameters<NonNullable<Parameters<typeof onLaunchFiles>[1]>['setConsumer']>[0];
  let launch: Consumer = () => {};
  const take = vi.fn();
  onLaunchFiles(take, { setConsumer: (fn) => (launch = fn) });
  launch({}); // opened without a file
  const a = new File(['1. e4 e5 1-0'], 'a.pgn');
  launch({ files: [{ getFile: () => Promise.reject(new Error('gone')) }, { getFile: () => Promise.resolve(a) }] });
  await vi.waitFor(() => expect(take).toHaveBeenCalled());
  expect(take.mock.calls).toEqual([[[a]]]);
  onLaunchFiles(take, undefined); // other browsers have no queue
});
