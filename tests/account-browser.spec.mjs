import { test, expect } from "@playwright/test";
import { scan } from "./helpers/axe.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";
import { mockFirebase } from "./helpers/firebase-auth.mjs";

let server, firebase;
test.beforeAll(async () => {
  firebase = mockFirebase();
  server = await startCartServer({ firebaseAuth: firebase.auth });
});
test.afterAll(() => server.close());

for (const colorScheme of ["light", "dark"]) test(`account recovery works by keyboard at 320 pixels in the ${colorScheme} theme`, async ({ browser }) => {
  test.slow(); // Six accessibility scans.
  const context = await browser.newContext({ colorScheme, reducedMotion: "reduce", viewport: { width: 320, height: 800 } });
  const page = await context.newPage();
  const blocked = [];
  page.on("console", (message) => { if (/Content Security/.test(message.text())) blocked.push(message.text()); });
  const check = async () => {
    expect(await scan(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  };
  const mail = (type) => firebase.outbox.filter((item) => item.type === type && item.email === email).at(-1);
  const email = `${colorScheme}@example.com`;
  await page.goto(server.origin + "/account/register/");
  await page.getByLabel("Display name").fill("Sam");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/Choose a password/).fill("old-password");
  await page.getByLabel("Confirm password").fill("old-password");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/We sent you a link/)).toBeVisible();
  await check();
  const signIn = async (password) => {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.keyboard.press("Enter");
  };
  await signIn("old-password");
  await expect(page.getByText(/Confirm your email address before signing in/)).toBeVisible();
  await check();
  await page.goto(`${server.origin}/account/action/?mode=verifyEmail&oobCode=${mail("VERIFY_EMAIL").oobCode}`);
  await check();
  await page.getByRole("button", { name: "Confirm email address" }).press("Enter");
  await expect(page.getByText(/Your email address is confirmed/)).toBeVisible();
  await signIn("old-password");
  await page.getByRole("button", { name: "Sign out everywhere" }).press("Enter");
  await expect(page.getByText(/You are signed out on every browser/)).toBeVisible();
  await page.goto(server.origin + "/account/sign-in/");
  await page.getByRole("link", { name: "Forgot your password?" }).press("Enter");
  await check();
  await page.getByLabel("Email address").fill(email);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/If an account uses that address/)).toBeVisible();
  await check();
  await expect.poll(() => !!mail("PASSWORD_RESET")).toBe(true);
  await page.goto(`${server.origin}/account/action/?mode=resetPassword&oobCode=${mail("PASSWORD_RESET").oobCode}`);
  await check();
  await page.getByLabel(/^New password/).fill("new-password");
  await page.getByLabel("Confirm new password").fill("new-password");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Your password was changed/)).toBeVisible();
  await page.goto(server.origin + "/account/action/");
  await check();
  expect(blocked).toEqual([]);
  await context.close();
});
