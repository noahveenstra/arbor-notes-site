import { suggestArborTopics } from "./arbor-topics.mjs";

self.addEventListener("message", event => {
  const topics = suggestArborTopics(event.data).map(topic => ({
    id: topic.id,
    title: topic.title,
    noteCount: topic.passages.length,
    passages: topic.passages.slice(0, 6)
  }));
  self.postMessage(topics);
});
