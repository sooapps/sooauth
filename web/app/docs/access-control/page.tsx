import type { Metadata } from "next";
import { authUrl } from "../../../lib/site";
import { C, Code, DashboardPath, DocLink, DocTitle, H2, H3, List, Note, P, Steps, Table } from "../../../components/docs-kit";

export const metadata: Metadata = {
  title: "Sign-up and sign-in access",
  description: "Close self-service sign-up, pause all sign-ins, and add users yourself from the dashboard.",
};

export default function AccessControlPage() {
  return (
    <article>
      <DocTitle
        lead={
          <>
            Decide who can get into your app. Close self-service sign-up and add users yourself, or pause all sign-ins. Both switches are in <DashboardPath>Sign-in methods → Who can sign up and sign in</DashboardPath>. The API enforces them, not just the sign-in page.
          </>
        }
      >
        Sign-up and sign-in access
      </DocTitle>

      <H2 id="switches">The switches</H2>
      <Table
        head={["Switch", "Off means", "Default"]}
        rows={[
          ["Allow sign-ups", "Nobody can create an account on their own. Existing users still sign in. You add new users from the dashboard.", "On"],
          ["Allow sign-ins", "Nobody in this project can sign in, and sessions can't be refreshed. Dashboard owners are not affected.", "On"],
          ["Passkeys", <>Users can add a passkey and sign in with it. See <DocLink href="/docs/passkeys">Passkeys</DocLink>.</>, "Off"],
        ]}
      />
      <P>Changes apply right away, with no deploy needed. Turn a switch back on and everything works as before.</P>

      <H2 id="sign-up-off">When sign-ups are off</H2>
      <List>
        <li>The hosted page and the <DocLink href="/docs/embed-widget">embed widget</DocLink> hide &quot;Create account&quot; and show sign-in only.</li>
        <li><C>POST /auth/sign-up</C> returns <C>403 sign_up_disabled</C>.</li>
        <li>A <DocLink href="/docs/otp">one-time code</DocLink> never creates an account. For an unknown email, send answers the same as for a known one but sends nothing, so it doesn&apos;t reveal who has an account.</li>
        <li>Google, GitHub and other <DocLink href="/docs/social-login">social sign-ins</DocLink> work for existing users. A new person is sent back to the sign-in page with <C>error=sign_up_disabled</C>.</li>
      </List>

      <H2 id="sign-in-off">When sign-ins are off</H2>
      <List>
        <li>Password, code, social and passkey sign-in all return <C>403 sign_in_disabled</C>. The answer is the same whether the password is right or wrong.</li>
        <li>Sign-up is refused too (<C>403 sign_in_disabled</C>) and hidden, since a new account couldn&apos;t be used.</li>
        <li><C>/oauth/token</C> refuses refresh tokens and authorization codes: <C>400 invalid_grant</C> with <C>error_description: &quot;sign_in_disabled&quot;</C>.</li>
        <li><C>/oauth/authorize</C> redirects back to your app with <C>error=access_denied</C>.</li>
        <li>Access tokens already issued stay valid until they expire, at most <strong>15 minutes</strong>. To cut a user off at once, <DocLink href="/docs/users-and-sessions">disable the user</DocLink>.</li>
      </List>
      <Note tone="warn">Turning sign-ins off locks out every end user of the project. Use it for maintenance, an incident, or before launch.</Note>

      <H2 id="add-users">Add users from the dashboard</H2>
      <P>
        Open <DashboardPath>Users → Add user</DashboardPath>, enter an email and pick how the person signs in. This works whether sign-ups are open or closed, and it is the way to give access when they are closed.
      </P>
      <Table
        head={["Option", "How the user signs in", "Needs"]}
        rows={[
          ["Email code", "With a 6-digit code sent to that email. No password.", <><DocLink href="/docs/sign-in-methods">Sign-in method</DocLink> “One-time code” or “Password or code”</>],
          ["Generated password", "With a strong random password (16+ characters) that you share with them.", "Sign-in method “Password” or “Password or code”"],
        ]}
      />
      <Steps>
        <li>The account is created already verified: you vouched for the email.</li>
        <li>A generated password is shown <strong>once</strong>. sooauth stores only its hash. If it&apos;s lost, the user can use “Forgot password”.</li>
        <li>If the project&apos;s settings would stop that user from signing in (for example codes are off), the dashboard tells you right away.</li>
        <li>An audit entry <C>app_user_created</C> is written and the <DocLink href="/docs/webhooks">webhook</DocLink> <C>user.created</C> fires with <C>&quot;method&quot;: &quot;dashboard&quot;</C>.</li>
      </Steps>

      <H2 id="errors">Errors for custom UIs</H2>
      <P>If you built your own sign-in screens, show the <C>message</C> or your own text for these codes:</P>
      <Code title="Sign-up closed">{`POST ${authUrl}/auth/sign-up
403 { "error": "sign_up_disabled", "message": "New accounts can't be created here. Ask the app owner for an account." }`}</Code>
      <Code title="Sign-in paused">{`POST ${authUrl}/auth/sign-in
403 { "error": "sign_in_disabled", "message": "Sign-in is turned off for this app right now." }`}</Code>
      <H3 id="widget-config">Reading the switches</H3>
      <P>
        <C>GET /v1/widget/config?client_id=…</C> returns them in <C>auth_config</C>, so your UI can hide the sign-up link before the user tries:
      </P>
      <Code>{`"auth_config": {
  "primary_auth_mode": "both",
  "sign_up_disabled": true,
  "sign_in_disabled": false,
  "passkeys_enabled": true
}`}</Code>
    </article>
  );
}
