import { buildIndexPlan, type PlanRequest } from './plan';

self.onmessage = (event: MessageEvent<PlanRequest>) => self.postMessage(buildIndexPlan(event.data));
