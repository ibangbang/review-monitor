import { AppleAdapter } from './apple';
import { GoogleAdapter } from './google';
import { HuaweiAdapter } from './huawei';
import { MockAdapter } from './mock';
import type { StoreReviewAdapter } from './types';
import { WorkerError } from '../worker/errors';

const adapters = new Map<string, StoreReviewAdapter>();
for (const adapter of [new AppleAdapter(), new GoogleAdapter(), new HuaweiAdapter(), new MockAdapter()]) {
  adapters.set(adapter.storeType, adapter);
}

export const adapterRegistry = {
  get(storeType: string): StoreReviewAdapter {
    const adapter = adapters.get(storeType);
    if (!adapter) {
      throw WorkerError.permanent('STORE_TYPE_UNSUPPORTED', `暂不支持采集该市场: ${storeType}`);
    }
    return adapter;
  },
  has(storeType: string): boolean {
    return adapters.has(storeType);
  },
  list(): StoreReviewAdapter[] {
    return [...adapters.values()];
  },
};

export type { StoreReviewAdapter };
