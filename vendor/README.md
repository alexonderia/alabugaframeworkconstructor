# Framework dependency

The active package is `alabuga-framework-1.4.2.tgz`, built from the independent `../alabuga-framework` source repository with version 1.4.2. It is consumed without transformations. The constructor does not change library JavaScript, CSS, declarations or installed files.

Build and test in the Framework repository. Run `npm pack --ignore-scripts --pack-destination ../alabugaframeworkconstructor/vendor` after a successful build. Update the constructor's exact version and all workspace dependencies, run `npm install --ignore-scripts`, then compatibility, build and browser contract checks.

Historical archives and the inspector patch describe previous versions and are not part of the active build.
