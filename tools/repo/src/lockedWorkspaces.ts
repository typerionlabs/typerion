/*
 * Whether `bun.lock` records each workspace member's dependencies as its own `package.json` declares
 * them. A frozen install checks only what the lock resolves, so a member whose lists changed, such as
 * by moving a dependency between sections, installs cleanly from a lock that no longer agrees with it.
 */

/*
 * Types.
 */

/** A member's dependency lists, by section, then name, then the range it declares. */
export type DependencyLists = Readonly<Partial<Record<DependencySection, Readonly<Record<string, string>>>>>;

export type DependencySection = (typeof SECTIONS)[number];

/*
 * Constants.
 */

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

/** A comma before a closing bracket, which `bun.lock` writes and JSON refuses. */
const TRAILING_COMMA = /,(\s*[}\]])/g;

/*
 * Helpers.
 */

/**
 * Each way the lock's `workspaces` disagree with the members' own lists, naming the member, the section
 * and the dependency. A dependency moved between sections differs in both. Empty when they agree.
 * @throws When `lockText` isn't a lock with a `workspaces` table.
 */
export function listLockDifferences(
  members: ReadonlyMap<string, DependencyLists>,
  lockText: string
): readonly string[] {
  const locked = readLockedWorkspaces(lockText);
  const paths = [...new Set([...members.keys(), ...locked.keys()])].toSorted();
  return paths.flatMap(path => {
    const declared = members.get(path);
    const recorded = locked.get(path);
    const label = path === '' ? 'the root' : path;
    if (declared === undefined) {
      return [`${label}: bun.lock records a member no package.json declares.`];
    }
    if (recorded === undefined) {
      return [`${label}: bun.lock has no entry for this member.`];
    }
    return SECTIONS.flatMap(section => compareSection(label, section, declared[section], recorded[section]));
  });
}

function readLockedWorkspaces(lockText: string): ReadonlyMap<string, DependencyLists> {
  const lock = JSON.parse(lockText.replace(TRAILING_COMMA, '$1')) as {
    readonly workspaces?: Readonly<Record<string, DependencyLists>>;
  };
  if (lock.workspaces === undefined) {
    throw new Error('bun.lock has no workspaces table.');
  }
  return new Map(Object.entries(lock.workspaces));
}

function compareSection(
  label: string,
  section: DependencySection,
  declared: Readonly<Record<string, string>> = {},
  recorded: Readonly<Record<string, string>> = {}
): readonly string[] {
  const names = [...new Set([...Object.keys(declared), ...Object.keys(recorded)])].toSorted();
  return names.flatMap(name => {
    const want = declared[name];
    const have = recorded[name];
    if (want === have) {
      return [];
    }
    if (have === undefined) {
      return [`${label}: ${name} is in package.json's ${section} as ${want}, and not in bun.lock's.`];
    }
    if (want === undefined) {
      return [`${label}: ${name} is in bun.lock's ${section} as ${have}, and not in package.json's.`];
    }
    return [`${label}: ${name} is ${want} in package.json's ${section}, and ${have} in bun.lock's.`];
  });
}
