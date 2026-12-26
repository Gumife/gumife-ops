# dsh-gumife-ops

Local build of the OPS toolset. To solve real problems in AI file operations — wrong edits, retry loops, always-resident tool schemas and hard-to-audit calls — it adds bounded, compact, auditable `ops_*` tools and optionally hides some official tools. Token savings are an outcome of solving those problems, not the goal itself. Small change surface and low intrusion, so it stays broadly compatible with other plugins.

This package is a local adaptation of `dsh-ops@0.5.4`: the Niubash payload still ships but is not used by default (the Bash executor runs the system Git Bash), and it omits the upstream `ops-ptc` preset.

- (Windows only) Enable `ops_bash` with DSH-native bash semantics; the Standard preset uses it in place of the official pwsh, while compatibility mode keeps the official tools
- Add `ops_` tools to the built-in presets (Standard, PTC, Cordis). This can be turned off. Minimal only gains the dynamic tool loading described below.
- Enable DSH's reserved `tools_addition` dynamic tool loading and offer progressively disclosed tools as the loading platform for advanced capabilities (PDF/Word reading, very large multi-file edits), reducing token use in common scenarios without inflating the system prompt.

Open the settings page through the "Included components" section below.