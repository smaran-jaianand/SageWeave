import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { SelfLearningStore } from '../src/storage/self-learning-store.mjs'

async function studyStore(t) {
  const directory = await mkdtemp(join(tmpdir(), 'sageweave-study-test-'))
  const store = await new SelfLearningStore(directory).open()
  t.after(async () => {
    store.close()
    await rm(directory, { recursive: true, force: true })
  })
  return store
}

function hasText(store, topicId, term) {
  return store.retrieve(topicId, term).sections.some(section => section.content.includes(term))
}

test('replaces indexed study notes and removes their text when a folder is deleted', async t => {
  const store = await studyStore(t)
  const { id: topic } = store.createTopic({ title: 'Notebook study' })
  const folder = store.saveNote(topic, { title: 'Folder', isFolder: true })
  const note = store.saveNote(topic, { title: 'Note', parentId: folder.id, content: 'Quartzarchive first version' })
  assert.ok(hasText(store, topic, 'Quartzarchive'))
  store.saveChat({ topicId: topic, question: 'What does the note say?', answer: 'Quartzarchive first version' })

  store.saveNote(topic, { ...note, title: 'Renamed note', content: 'Coppernotebook updated version' })
  assert.equal(hasText(store, topic, 'Quartzarchive'), false)
  assert.ok(hasText(store, topic, 'Coppernotebook'))
  assert.equal(store.getTopic(topic).messages.length, 2)

  assert.equal(store.deleteNote(topic, folder.id), true)
  assert.equal(hasText(store, topic, 'Coppernotebook'), false)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM chunk_vectors').get().n, 0)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM learning_chunk_search').get().n, 0)
})

test('rebuilds legacy study indexes from current items without dropping saved sources or chat', async t => {
  const store = await studyStore(t)
  const { id: topic } = store.createTopic({ title: 'Previous database' })
  store.saveNote(topic, { title: 'Kept note', content: 'Coppernotebook current content' })
  const removedNote = store.saveNote(topic, { title: 'Removed note', content: 'Legacyorphan deleted content' })
  store.saveChat({ topicId: topic, question: 'An earlier question', answer: 'Old answer' })
  const source = store.addExtractedSource({
    topicId: topic, kind: 'document', name: 'Source.txt',
    extracted: { text: 'Zirconextract retained content', sections: [{ text: 'Zirconextract retained content', locator: 'Document' }] },
  })
  const bookmark = store.saveBookmark(topic, { sourceId: source.id, title: 'Bookmark', comment: 'Bookmarkthought retained' })
  store.saveAnnotation(topic, { sourceId: source.id, quoteText: 'Annotationthought retained' })
  store.db.exec(`
    DROP TRIGGER study_chunk_delete;
    DROP TRIGGER study_note_delete;
    DROP TRIGGER study_bookmark_delete;
    DROP TRIGGER study_annotation_delete;
    DROP INDEX idx_chunks_owner;
    ALTER TABLE chunks DROP COLUMN owner_id;
  `)
  store.db.prepare('DELETE FROM notes WHERE id = ?').run(removedNote.id)
  store.db.prepare(`UPDATE chunks SET text = 'Quartzarchive stale content' WHERE title = 'Note: Kept note'`).run()
  store.db.prepare(`UPDATE learning_chunk_search SET text = 'Quartzarchive stale content' WHERE title = 'Note: Kept note'`).run()
  assert.ok(hasText(store, topic, 'Quartzarchive'))
  assert.ok(hasText(store, topic, 'Legacyorphan'))
  store.close()

  await store.open()
  assert.equal(hasText(store, topic, 'Quartzarchive'), false)
  assert.equal(hasText(store, topic, 'Legacyorphan'), false)
  assert.ok(hasText(store, topic, 'Coppernotebook'))
  assert.ok(hasText(store, topic, 'Zirconextract'))
  assert.ok(hasText(store, topic, 'Bookmarkthought'))
  assert.ok(hasText(store, topic, 'Annotationthought'))
  assert.equal(store.getTopic(topic).messages.length, 2)

  store.saveBookmark(topic, { id: bookmark.id, title: 'Bookmark', comment: 'Bookmarkrewrite' })
  assert.equal(hasText(store, topic, 'Bookmarkthought'), false)
  assert.ok(hasText(store, topic, 'Bookmarkrewrite'))
  assert.equal(store.deleteSource(topic, source.id), true)
  assert.equal(hasText(store, topic, 'Bookmarkrewrite'), false)
  assert.equal(hasText(store, topic, 'Annotationthought'), false)
})

test('original study assets remain reachable with long filenames', async t => {
  const store = await studyStore(t)
  const name = await store.writeAsset('asset-1234567890123-fixture', 'a'.repeat(115) + '.txt', Buffer.from('fixture asset'))
  assert.ok(name.length > 120)
  assert.equal(await readFile(store.assetPath(name), 'utf8'), 'fixture asset')
})
