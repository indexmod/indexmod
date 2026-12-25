import test from "node:test";
import assert from "node:assert/strict";
import {searchEntries, attentionEntries} from "../src/agent-catalogue.js";

test("search labels unfinished entries and prefers ready articles at equal relevance", () => {
  const pages = [
    {slug:"tokyo-a",title:"Tokyo A",readiness:"starter-template"},
    {slug:"tokyo-b",title:"Tokyo B",readiness:"ready"},
    {slug:"tokyo-c",title:"Tokyo C",draft:true,readiness:"ready"}
  ];
  const hits = searchEntries(pages,"Tokyo",10);
  assert.equal(hits.totalMatches,2);
  assert.deepEqual(hits.articles.map(p=>p.readiness),["ready","starter-template"]);
  assert.equal(hits.articles[0].url,"https://indexmod.press/tokyo-b");
  assert.equal(searchEntries(pages,"Tokyo A",1).articles[0].slug,"tokyo-a");
  assert.deepEqual(attentionEntries(pages).map(p=>p.slug),["tokyo-a"]);
});
