import assert from 'node:assert/strict';
import test from 'node:test';
import { literalShellFileWork, shellFileWork } from '../../lib/ptc/shell-file-work.js';

const BT = String.fromCharCode(96);

const reads = [
    'ls -la',
    'Get-ChildItem C:\\',
    'cat a.txt',
    'cat < a.txt',
    'echo x > out.txt',
    'grep -n foo a.txt',
    'rg foo',
    'sed -i "s/a/b/" f.txt',
    'perl -i -pe "s/a/b/" f.txt',
    'find . -name "*.js"',
    'Select-String -Path a.txt',
    'head -n 3 a.txt',
    'wc -l a.txt',
    'cat a.txt | grep x',
    'cmd 2>&1 > out.txt',
    'grep --file patterns.txt a.txt',
];

const notReads = [
    'echo hi',
    'echo x | grep foo',
    'cat -',
    'grep foo',
    'cat <<< x',
    'echo `date`',
    'echo $HOME',
    'grep --help',
    'foo bar',
    'grep -P x f.txt',
    'sed -n "1,2p"',
    'awk "{print $1}" f.txt',
    'cmd 2>&1',
    'rg --version',
];

test('commands that name a file are file work', () => {
    for (const command of reads)
        assert.equal(shellFileWork(command), true, command);
});

test('commands that only touch stdio or dynamic syntax are not', () => {
    for (const command of notReads)
        assert.equal(shellFileWork(command), false, command);
});

test('a pipeline into a filter is not a file read by that filter', () => {
    assert.equal(shellFileWork('echo x | rg foo'), false, 'rg with no operand after a pipe reads stdin');
    assert.equal(shellFileWork('rg foo'), true, 'rg with no operand and no pipe walks the tree');
    assert.equal(shellFileWork('cat a.txt | rg foo'), true, 'the cat half still names a file');
});

test('redirection into or out of a file is file work, a here-document is not', () => {
    assert.equal(shellFileWork('echo hi > out'), true);
    assert.equal(shellFileWork('cat < in'), true);
    assert.equal(shellFileWork('cat >> out'), true);
    assert.equal(shellFileWork('cat <<< "text"'), false);
    assert.equal(shellFileWork('cat <<EOF'), false);
});

test('an unrecognized flag is refused rather than guessed', () => {
    assert.equal(shellFileWork('grep -P x f.txt'), false);
    assert.equal(shellFileWork('head --weird a.txt'), false);
    assert.equal(shellFileWork('head -n 3 a.txt'), true, 'a known flag pair still passes');
});

test('literalShellFileWork accepts a plain command property and refuses anything else', () => {
    assert.equal(literalShellFileWork('({command: "cat a.txt"})', 1), true);
    assert.equal(literalShellFileWork("({command: 'cat a.txt'})", 1), true);
    assert.equal(literalShellFileWork('({command: ' + BT + 'cat a.txt' + BT + '})', 1), true);
    assert.equal(literalShellFileWork('({description: "d", command: "cat a.txt"})', 1), true);
    assert.equal(literalShellFileWork('({cwd: "x", script: "cat a.txt"})', 1), true);
    assert.equal(literalShellFileWork('({command: ' + BT + 'cat ${f}' + BT + '})', 1), false, 'a template with substitutions is not literal');
    assert.equal(literalShellFileWork('({command: "cat a.txt})', 1), false, 'an unterminated command literal is refused');
    assert.equal(literalShellFileWork('({description: "d"})', 1), false, 'no command property');
    assert.equal(literalShellFileWork('({command: "echo hi"})', 1), false);
});