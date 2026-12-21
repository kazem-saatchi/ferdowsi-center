// utils/handleServerAction.ts
//
// Not a "use server" module on purpose: every export of such a module becomes
// an endpoint the browser can call. This is a helper the actions call, not an
// action itself.

import { ElectionInspector, Person, Role } from "@prisma/client";
import { cookies } from "next/headers";
import { SafePerson } from "@/schema/personSchema";
import { findInspector } from "@/server/elections/inspectors";
import { VOTER_COOKIE } from "@/server/elections/voterCookie";
import { CookieVoter, findCookieVoter } from "@/server/elections/voting";
import { verifyToken } from "./auth";
import { ADMIN_PANEL_ROLES, hasRole, WRITE_ROLES } from "./permissions";
import { errorMSG, successMSG } from "./messages";

export interface ActionResponse<T> {
  success: boolean;
  message: string;
  data?: T;
}

export interface ServerActionOptions {
  /** Roles allowed to run the action — `WRITE_ROLES` or `ADMIN_PANEL_ROLES`
   *  from `utils/permissions`. Leave it out only when the action decides on
   *  its own, e.g. a user reading their own shop. */
  allow?: readonly Role[];
}

/** `verifyToken` no longer reads the bcrypt hash, so the user handed to an
 *  action is a `SafePerson`. `TUser` still defaults to `Person` because most
 *  actions annotate their parameter that way; no action reads `password`, so
 *  the default is only a source-compatibility shim. Narrow an action to
 *  `SafePerson` and it keeps working — once they all have, the default and the
 *  assertion below can go. */
export async function handleServerAction<T, TUser extends SafePerson = Person>(
  action: (user: TUser) => Promise<T>,
  options: ServerActionOptions = {}
): Promise<ActionResponse<T>> {
  try {
    // Verify token and extract user data
    const authResult = (await verifyToken()) || null;

    if (!authResult.person || !authResult.success) {
      return {
        success: false,
        message: authResult.unavailable
          ? errorMSG.authUnavailable
          : errorMSG.unauthorized,
      };
    }

    if (options.allow && !hasRole(authResult.person.role, options.allow)) {
      return {
        success: false,
        message: errorMSG.noPermission,
      };
    }

    // Execute the action with user context
    const data = await action(authResult.person as TUser);
    return succeeded(data);
  } catch (error) {
    return failed(error);
  }
}

function succeeded<T>(data: T): ActionResponse<T> {
  return {
    success: true,
    message: successMSG.actionSucceeded,
    data,
  };
}

function failed<T>(error: unknown): ActionResponse<T> {
  const message =
    error instanceof Error ? error.message : errorMSG.unknownError;
  return {
    success: false,
    message: message,
  };
}

/** An admin-panel action that changes data: ADMIN only. Every action that
 *  creates, updates or deletes goes through this — the policy test in
 *  __tests__/auth/actionPermissions.test.ts fails otherwise. */
export async function adminWriteAction<T, TUser extends SafePerson = Person>(
  action: (user: TUser) => Promise<T>
): Promise<ActionResponse<T>> {
  return handleServerAction(action, { allow: WRITE_ROLES });
}

/** An admin-panel action that only reads: ADMIN and MANAGER. */
export async function adminReadAction<T, TUser extends SafePerson = Person>(
  action: (user: TUser) => Promise<T>
): Promise<ActionResponse<T>> {
  return handleServerAction(action, { allow: ADMIN_PANEL_ROLES });
}

/** An election admin page reading data: ADMIN only. MANAGER is the sitting
 *  board, often standing again, so it sees nothing of an election before the
 *  results are published (docs/election/README.md). Hence `WRITE_ROLES`, not
 *  `ADMIN_PANEL_ROLES` like `adminReadAction`. */
export async function electionAdminReadAction<
  T,
  TUser extends SafePerson = Person,
>(action: (user: TUser) => Promise<T>): Promise<ActionResponse<T>> {
  return handleServerAction(action, { allow: WRITE_ROLES });
}

/** An election inspector's action (بازرس): signed in, any role, and an
 *  inspector of `electionId`. Inspectors are often plain owners, so the role
 *  decides nothing here; the ElectionInspector row does. `electionId` comes
 *  from the browser, which is fine: it only chooses which inspector row to
 *  look for, and the person comes from the session. */
export async function inspectorAction<T, TUser extends SafePerson = Person>(
  electionId: string,
  action: (user: TUser, inspector: ElectionInspector) => Promise<T>
): Promise<ActionResponse<T>> {
  return handleServerAction<T, TUser>(async (user) => {
    const inspector =
      typeof electionId === "string" && electionId
        ? await findInspector(electionId, user.id)
        : null;
    if (!inspector) {
      throw new Error(errorMSG.notElectionInspector);
    }
    return action(user, inspector);
  });
}

/** A voter's action on the public voting page: no login. The voter comes only
 *  from the signed voting cookie (server/elections/voterCookie.ts), never from
 *  an argument, and `action` gets that voter, never a Person. Refused when the
 *  cookie is missing, altered or expired, when the link was replaced since,
 *  or when the election is not taking votes. */
export async function voterAction<T>(
  action: (voter: CookieVoter) => Promise<T>
): Promise<ActionResponse<T>> {
  try {
    const found = await findCookieVoter(cookies().get(VOTER_COOKIE)?.value);
    if (!found.ok) {
      return { success: false, message: found.message };
    }
    return succeeded(await action(found.voter));
  } catch (error) {
    return failed(error);
  }
}
