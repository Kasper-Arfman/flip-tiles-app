// Which kind of deploy this is. The website workflow sets it to true when it deploys the branch
// `test` (the test server, test--<site>.netlify.app: docs/developer/testing/test-branch.md), so a
// test deploy knows it is one by its own code, not only by its address. If such a deploy is ever
// published by mistake (and so serves the live address), its functions refuse to touch the live
// store: the apps then see the server as offline and keep their games until the real one is back.
export const TEST_DEPLOY = false;
