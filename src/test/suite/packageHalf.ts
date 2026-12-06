/**
 * BACKLOG INFRA-202. The line the suite's spec on the package sortedcontainers prints into the run's log, naming the half it took
 * (`src/test/suite/runExamples.test.ts`, the spec of P2-111). That spec has one title for both of its halves, so a run's log said nowhere
 * which ran: on CI it was read from the line the step of the package prints (BACKLOG P2-200), and on a machine that has the package from
 * nothing. The line is made here, apart from the spec, where a unit spec runs it on each half (`src/test/unit/suitePackageHalf.test.ts`).
 */

/**
 * The line of the run's log that names the half the spec on the package takes. `hasPackage` is whether the interpreter the spec starts
 * imports the package sortedcontainers: then the solution that uses `SortedList`, `SortedDict` and `SortedSet` without an import is
 * checked against the package itself and passes; where it cannot, each line of the solution's failure says what to install.
 */
export function lineOfTheHalf(hasPackage: boolean): string {
  return hasPackage
    ? '[P2-111] the interpreter imports the package sortedcontainers: the spec takes its half that passes'
    : '[P2-111] the interpreter cannot import the package sortedcontainers: the spec takes its half of a missing package, which says what to install';
}
