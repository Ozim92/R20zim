const assert = require('node:assert/strict');
const {getEntry, permittedUrl, safeFilename} = require('./roll20-handout-json.user.js');
assert.deepEqual(getEntry({handout: {title:'A',blobNotes:'',blobGmNotes:'secret'}}), {title:'A', fields:{notes:'', gmnotes:'secret'}});
assert.deepEqual(getEntry({handouts: [{attributes:{name:'Old',inplayerjournals:'all'},blobNotes:'a'}]}), {title:'Old',fields:{notes:'a'}});
assert.throws(() => getEntry({handouts:[{},{}]}));
assert.throws(() => getEntry({handout:{blobNotes:{x:1}}}));
assert.throws(() => getEntry({handout:{blobNotes:'a'.repeat(900001)}}));
assert.equal(permittedUrl('https://app.roll20.net/handout/a'), 'https://app.roll20.net/handout/a');
assert.equal(permittedUrl(null), null);
assert.equal(permittedUrl('http://example.com/'), null);
assert.equal(permittedUrl('javascript:void(0)'), null);
assert.equal(permittedUrl('https://u:p@example.com'), null);
assert.equal(safeFilename(' Hey / there '), 'Hey___there');
console.log('11 checks passed');

