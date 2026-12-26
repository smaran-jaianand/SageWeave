# Maintenance and GitHub audit

SageWeave’s GitHub repository was audited on December 26, 2026. The review compared the working app with the live default branch and verified the cleanup against disposable projects and study data.

## GitHub baseline

| Check | Finding before the update |
| --- | --- |
| Repository | Public, active, and writable by the signed-in account |
| Default branch | `main` at `b12e34850a194508e19fa77dcea3f270b6a1bfd4` |
| Open pull requests | None |
| Actions | No existing workflows |
| Default branch rules | GitHub reported the branch as unprotected with no effective rules |
| Releases | None |
| Repository metadata | No description or root license file |

The working app already included the local API, workspace launcher, lockfile, and newer UI routes and components. Those reviewed source files belong in the update. Screenshots, local reference material, databases, app caches, and temporary automation stay with the local workspace.

[SageWeave on GitHub](https://github.com/smaran-jaianand/SageWeave)

## Cleanup in this update

- **Data integrity.** Study notebook rows own their index entries. Editing or deleting a note removes its previous text from retrieval. Bookmark and annotation rows follow the same rule. Existing databases rebuild from the current rows. Original study sources and chat transcripts are kept.
- **Project operations.** Open File reads actual source. Find in file counts literal matches and navigates between them. Explorer describes a browser draft as a browser draft. Terminal Enter sends a complete line to the local shell from the active project folder.
- **Privacy and feedback.** The project chat history preference controls browser storage and server-side chat history and generation caching. Stop propagates cancellation to the provider request. Profile saves locally. Help links to the repository issue tracker, Sensor Data filters and inspects demo readings, and unused controls with no supported action were removed.
- **Maintainability.** The editor is a separate component, old study panel implementations and unused code are removed, and routes load on demand. The build checks for unused TypeScript code. Lint, server tests, and browser tests run through the documented commands and the new Windows and Linux workflow.
- **Dependencies.** The original production dependency graph reported 47 advisories. The cleanup updated the API framework, router, document parser, and terminal WebSocket library and resolved the remaining flagged transitive versions. The final production dependency audit reported no known vulnerabilities at the time of the check.

## Verification

| Command or scenario | Coverage |
| --- | --- |
| `pnpm install --frozen-lockfile` | Installs the pinned workspace dependencies and builds the native SQLite binding where needed |
| `pnpm lint` and `pnpm build` | Source validation and a production bundle |
| `pnpm test` | Local project indexing, retrieval, caches, reports, providers, Git, Electronics discovery, and the study migration |
| `pnpm test:browser` | Single-file entry, Find, draft persistence, project detachment, wheel navigation, graph pinning and context export, terminal Enter, privacy, Profile, and active routes |
| Study and Electronics API checks | Text extraction for all six supported upload formats, study state and exports, circuit discovery, and local REST readings |
| `pnpm audit --prod --audit-level high` | Registry advisories in the production dependency graph |

The draft pull request records the actual check results and links to the Actions runs. GitHub account settings stay as audit findings for review.

The first clean runs exposed a prompt path test that depended on the host platform and a Windows SQLite build that needed an earlier Visual Studio toolchain. The prompt now uses the input path’s format, and Windows verification uses the Windows Server 2022 runner. [GitHub runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

## Remaining boundaries

Explorer drafts live in the browser. Live model calls, microphone behavior, firmware-backed Wokwi runs, and real hardware connections require their own verification. Incremental model streaming, disk-backed editing, full-project graph layout, and hardware adapters remain future work.
