import { buildIndexPlan, type PlanRequest, type PlanResponse } from './plan';

self.onmessage = async (event: MessageEvent<PlanRequest>) => {
  let response: PlanResponse;
  try {
    response = { plan: await buildIndexPlan(event.data) };
  } catch (error) {
    response = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
