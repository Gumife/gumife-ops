/** Command faces of the pinned Niubash payload.
 *
 *  Source of truth is the multi-call binary itself: `wpm links list` enumerates every implemented
 *  command (WinuxCmd 1.2.1 lists 171), while `env/false/kill/test/[/true` are answered argv0
 *  without a link being shipped for them, so they stay in this list as faces. `jq` and `link` were
 *  removed from WinuxCmd and must not be materialized: a face for either would shadow a user's own
 *  jq or the MSVC linker on PATH. Nothing here may exceed what the binary answers.
 */
import { createHash } from 'node:crypto';
export const NIUBASH_FACES = Object.freeze(["[","arch","b2sum","base32","base64","basename","basenc","cal","cat","chattr","chcon","chgrp","chmod","chown","chroot","cksum","clear","cmp","col","column","comm","cp","cpio","csplit","cut","cygpath","d2u","date","dd","df","diff","diff3","dir","dircolors","dirname","dos2unix","du","echo","egrep","env","envsubst","expand","expr","factor","false","fgrep","file","find","fmt","fold","free","getconf","getfacl","getopt","grep","groups","head","hexdump","hmac256","hostid","hostname","id","infocmp","install","join","kill","killall","ldd","less","ln","locale","locate","logger","logname","look","ls","lsattr","lsof","man","md5sum","mkdir","mkfifo","mkgroup","mknod","mkpasswd","mktemp","more","mpicalc","mv","namei","nice","nl","nohup","nproc","numfmt","od","paste","patch","pathchk","pgrep","pidof","pinky","pkill","pldd","pr","printenv","printf","ps","ptx","pwd","readlink","realpath","regtool","renice","reset","rev","rm","rmdir","runcon","sdiff","sed","seq","sha1sum","sha224sum","sha256sum","sha384sum","sha512sum","shred","shuf","sleep","sort","split","stat","stdbuf","strings","stty","sum","sync","tac","tail","tee","test","tic","timeout","toe","top","touch","tput","tr","tree","true","truncate","tsort","tty","tzset","u2d","uname","unexpand","uniq","unix2dos","unlink","updatedb","uptime","users","vdir","vmstat","w","watch","wc","whereis","which","who","whoami","wpm","xargs","xxd","yes"]);
/** Digest of the face list; the prepared-runtime key mixes it in, so a changed list never reuses a tree
 *  built for the previous one. */
export const NIUBASH_FACES_SHA256 = createHash('sha256').update(NIUBASH_FACES.join('\n')).digest('hex');
/** The multi-call binary every face dispatches to. */
export const NIUBASH_WINUXCMD = 'winuxcmd/usr/bin/winuxcmd.exe';
/** Payload-relative path of one argv0 face. */
export const niubashFacePath = (face) => `winuxcmd/usr/bin/${face}.exe`;
