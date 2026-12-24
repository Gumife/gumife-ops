import test from 'node:test';
import assert from 'node:assert/strict';
import { namesPackage } from '../../lib/client/row-schema.js';

const ID = 'dsh-win-pwsh7';
const names = (value) => namesPackage(value, ID);

test('a row names the package by id, id@version or as one path segment', () => {
    for (const value of [ID, ID + '@1.2.3', ID + '/bin', '/x/' + ID, '/x/' + ID + '/bin', '/x/' + ID + '@2'])
        assert.equal(names(value), true, value);
});

test('a fork whose id merely contains the package id is not the package', () => {
    for (const value of ['pkg-' + ID + '-old', 'obs-' + ID, ID + '-fork'])
        assert.equal(names(value), false, value);
});

test('a Windows path names the package by its segments', () => {
    assert.equal(names('C:\\Users\\x\\node_modules\\' + ID), true);
    assert.equal(names('C:\\x\\' + ID + '\\bin'), true);
});

test('a non-string is not a match', () => {
    for (const value of [undefined, null, 7, {}, []])
        assert.equal(names(value), false);
});
