import vm from 'node:vm';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const root = new URL('./extension/', import.meta.url);
let data = {}, listener;
const bookmarks = Array.from({length: 8}, (_, index) => ({id: String(index), url: `https://example${index}.com/`, title: `Bookmark ${index}`}));
const changes = {};
const event = name => ({addListener(callback) {changes[name] = callback;}});
let bookmarkWrites = 0;
const chrome = {
  runtime: {id: 'test', onMessage: {addListener(callback) {listener = callback;}}, async sendNativeMessage() {throw Error('unavailable');}},
  storage: {local: {async get() {return structuredClone(data);}, async set(value) {Object.assign(data, structuredClone(value));}}},
  bookmarks: {
    async getTree() {return [{id: 'root', title: '', children: bookmarks}];},
    async search(query) {return bookmarks.filter(bookmark => query.url ? bookmark.url === query.url : bookmark.title === query.title);},
    async create(bookmark) {bookmarkWrites++; const item = {...bookmark, id: randomUUID()}; bookmarks.push(item); return item;},
    async get(id) {return bookmarks.filter(bookmark => bookmark.id === id);},
    onChanged: event('changed'), onRemoved: event('removed')
  },
  tabs: {async create() {}, async update() {}}, action: {onClicked: event('clicked'), async setBadgeText() {}}
};
const context = vm.createContext({chrome, URL, structuredClone, setTimeout, crypto: {randomUUID}});
const core = await fs.readFile(new URL('core.js', root), 'utf8');
context.importScripts = () => vm.runInContext(core, context);
vm.runInContext(await fs.readFile(new URL('background.js', root), 'utf8'), context);
const C = context.DeskCore;
const request = (type, values = {}) => new Promise(resolve => listener({type, ...values}, {id: 'test', tab: {id: 37}}, resolve));
const getDesk = async () => (await request('get')).data;

// Upgrade preserves every URL, existing order and unrelated settings, with overflow archived.
data.desk = {
  version: 1, items: bookmarks.map(bookmark => ({...bookmark, category: 'AI', opens: 999})),
  settings: {...C.defaults, theme: 'dark', limit: 8}
};
let desk = await getDesk();
assert.equal(desk.version, 2);
assert.deepEqual(desk.items.filter(item => item.category === 'AI').map(item => item.id), ['0','1','2','3']);
assert.equal(desk.items.filter(item => item.category === 'inbox').length, 4);
assert.equal(desk.settings.theme, 'dark');
assert.ok(!('limit' in desk.settings));
assert.ok(desk.items.every(item => !('opens' in item)));
assert.equal(C.visible(desk.items).length, 4);
assert.equal(bookmarkWrites, 0);

// Full category is rejected without moving or creating anything.
let before = JSON.stringify(data);
assert.equal((await request('drop', {url: 'https://overflow.example/', category: 'AI'})).ok, false);
assert.equal((await request('add', {url: 'https://overflow.example/', category: 'AI'})).ok, false);
assert.equal(JSON.stringify(data), before);
assert.equal(bookmarkWrites, 0);

// Dragging a real bookmark records its title while preserving Chrome's tree and order.
await request('move', {id:'4', category:'CUHKSZ'});
await request('drop', {url:bookmarks[5].url, category:'CUHKSZ', beforeId:'4'});
desk = await getDesk();
assert.deepEqual(desk.items.filter(item => item.category === 'CUHKSZ').map(item => item.id), ['5','4']);
assert.deepEqual(bookmarks.map(bookmark => bookmark.id), ['0','1','2','3','4','5','6','7']);
await request('move', {id:'4', category:'CUHKSZ', beforeId:'5'});
await request('open', {url:bookmarks[4].url});
assert.deepEqual((await getDesk()).items.filter(item => item.category === 'CUHKSZ').map(item => item.id), ['4','5']);
assert.equal(bookmarkWrites, 0);

// New URL drags are desk-only, repeated drags do not duplicate it.
await request('drop', {url:'https://new.example/', title:'New', category:'生活'});
await request('drop', {url:'https://new.example/', category:'其他'});
assert.equal((await getDesk()).items.filter(item => item.url === 'https://new.example/').length, 1);
assert.equal(bookmarkWrites, 0);

// Competing requests cannot overfill the last slot.
await request('drop', {url:'https://one.example/', category:'CUHKSZ'});
const competing = await Promise.all([
  request('drop', {url:'https://two.example/', category:'CUHKSZ'}),
  request('drop', {url:'https://three.example/', category:'CUHKSZ'})
]);
assert.equal(competing.filter(result => result.ok).length, 1);
assert.equal((await getDesk()).items.filter(item => item.category === 'CUHKSZ').length, 4);

// Reconciliation responds to edits, never to Chrome's index order.
const independentOrder = (await getDesk()).items.map(item => item.id);
bookmarks.reverse(); bookmarks.find(item => item.id === '4').title = 'Renamed';
changes.changed(); await getDesk();
assert.deepEqual((await getDesk()).items.map(item => item.id), independentOrder);
assert.equal((await getDesk()).items.find(item => item.id === '4').title, 'Renamed');

// Scratch saves cannot overwrite bookmarks, and stale-tab writes must return a conflict.
const deskSnapshot = JSON.stringify((await getDesk()));
assert.equal((await request('getScratch')).data.text, '');
let saved = (await request('saveScratch', {text:'第一行\nDraft #1', revision:0})).data;
assert.equal(saved.conflict, false);
const raced = await Promise.all([
  request('saveScratch', {text:'Second', revision:1}),
  request('saveScratch', {text:'Third', revision:1})
]);
assert.equal(raced.filter(result => result.data.conflict).length, 1);
assert.equal((await request('getScratch')).data.text, 'Second');
assert.equal(JSON.stringify((await getDesk())), deskSnapshot);
assert.equal((await request('saveScratch', {text:'x'.repeat(200001),revision:2})).ok, false);

const transfer = formats => ({getData(type) {return formats[type] || '';}});
assert.equal(C.droppedLink(transfer({'text/uri-list':'#comment\r\nhttps://example.com/'})).url, 'https://example.com/');
assert.equal(C.droppedLink(transfer({'text/plain':'https://example.com/'})).url, 'https://example.com/');
assert.equal(C.droppedLink(transfer({'text/x-moz-url':'https://example.com/\nExample'})).title, 'Example');
for (const formats of [
  {'text/uri-list':'javascript:alert(1)'}, {'text/uri-list':'file:///etc/passwd'},
  {'text/plain':'not a URL'}, {'text/uri-list':'https://one.example/\nhttps://two.example/'},
  {'text/uri-list':'https://user:password@example.com/'}
]) assert.throws(() => C.droppedLink(transfer(formats)));
console.log('PASS: migration, four-slot capacity, independent order, native-title lookup, concurrency, scratch conflicts, URL drops.');
