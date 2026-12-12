import { suggestArborTopics } from "./arbor-topics.mjs";

self.addEventListener("message", event => {
  self.postMessage(suggestArborTopics(event.data));
});
