# GitHub setup for releases (checklist for the user, done together with the implementer)

Repo: `Stamm-Silberfuechse/sms` (public). Everything below is done by the user in the browser unless a `gh`
command is shown; the implementer verifies each step with the command in "Check". Do the steps in order.
Nothing here is needed before the release work starts.

## 1. Let workflows publish packages and releases

Settings → Actions → General → **Workflow permissions**: choose "Read and write permissions" (the release
workflow still declares minimal permissions per job) and tick "Allow GitHub Actions to create and approve pull
requests" **off**.

Check: `gh api repos/Stamm-Silberfuechse/sms/actions/permissions/workflow` shows `default_workflow_permissions: write`.

## 2. Protect release tags

Settings → Rules → Rulesets → New **tag** ruleset: name "release tags", target pattern `v*`, rules:
"Restrict creations" (only repository admins), "Restrict updates", "Restrict deletions". Without this anyone with
write access could publish a release by pushing a tag.

Check: `gh api repos/Stamm-Silberfuechse/sms/rulesets` lists it.

## 3. Branch protection (also useful today)

Settings → Rules → Rulesets → New **branch** ruleset: target `main` (and the release branch, if different):
"Require a pull request before merging", "Require status checks to pass" with the checks of the CI workflow
(`app`, `python`, and later `database`), "Block force pushes".

Decide with the user how `main` and `supabase-migration` relate (merge the branch into `main` once, then
work in short-lived branches?). Releases are cut from `main`.

## 4. Container registry (GHCR)

Nothing to enable: the first image push creates the package. Afterwards, for each package
(`sms-api`, `sms-web`, `sms-tools`) under the organization → Packages → package settings:
- **Change visibility → Public** (the VPS then pulls without a token; the repo is public anyway and the images
  contain no secrets);
- "Manage Actions access": add the repository `sms` with role **Write**, so later workflow runs can push.

Check: `docker pull ghcr.io/stamm-silberfuechse/sms-api:<tag>` works on the VPS without `docker login`.

## 5. First dry run

1. Create a **draft** pre-release by running the workflow with `workflow_dispatch`, version `2026.10.0-rc.1`,
   "pre-release" ticked. Draft releases are only visible to maintainers.
2. Download the tarball from the draft, run `sms-update install` from it on the VPS in a scratch directory
   (project name `smstest`, other ports) – see "Instances" in `README.md`.
3. When it works: publish the release, then delete the scratch install and the rc releases you don't want to keep
   (`gh release delete v2026.10.0-rc.1 --cleanup-tag` – only with the user's go).

## 6. Optional

- **Dependabot** for GitHub Actions and the Dockerfiles' base images (`.github/dependabot.yml`).
- **Notifications:** Settings → Notifications of the repository (or Watch → Custom → Releases) so the user gets an
  email for every release, including failed release workflows (Actions → "Notify on failure").
- **Environments:** a `release` environment with "required reviewers" = the user, referenced by the release job,
  gives a button "approve this release" between the checks and the publication. Recommended once releases are
  routine.
