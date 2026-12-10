import {
  CommerceError,
  id,
  text,
  user,
  address,
  product,
  listData,
} from "./commerce-models.mjs";
const email = (value) => {
  text(value, "email", 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    throw new CommerceError("Enter a valid email address.");
  return value;
};
const password = (value) => text(value, "password", 128, 8);
const phone = (value) => {
  text(value, "phone", 30, 7);
  if (!/^[+\d ()-]+$/.test(value))
    throw new CommerceError("Check the phone number.");
  return value;
};
export function addressBody(body) {
  return {
    name: text(body.name, "address name", 80),
    details: text(body.details, "address details", 500),
    phone: phone(body.phone),
    city: text(body.city, "city", 80),
  };
}
export function accountService(client) {
  const call = (path, method, body, token) =>
    client.request(`/api/v1/${path}`, { method, body, token });
  return {
    async authenticate(action, body) {
      const data = {
        email: email(body.email),
        password: password(body.password),
      };
      if (action === "register") {
        Object.assign(data, {
          name: text(body.name, "name", 80, 2),
          rePassword: password(body.rePassword),
          phone: phone(body.phone),
        });
        if (data.password !== data.rePassword)
          throw new CommerceError("The passwords must match.");
      }
      const result = await call(
        `auth/${action === "register" ? "signup" : "signin"}`,
        "POST",
        data,
      );
      if (typeof result.token !== "string" || result.token.length > 8192)
        throw new CommerceError(
          "The provider did not return a usable session.",
          502,
          "invalid_response",
        );
      const verified = await call(
        "auth/verifyToken",
        "GET",
        undefined,
        result.token,
      );
      const profile = user({ ...result.user, _id: verified.decoded?.id });
      const tokenExpires = Number.isFinite(verified.decoded?.exp)
        ? verified.decoded.exp * 1000
        : undefined;
      if (tokenExpires && tokenExpires <= Date.now())
        throw new CommerceError(
          "The provider session has expired. Sign in again.",
          401,
          "unauthorized",
        );
      return {
        token: result.token,
        user: profile,
        ...(tokenExpires ? { tokenExpires } : {}),
      };
    },
    async recover(action, body, session) {
      if (action === "forgot-password") {
        const value = email(body.email);
        await call("auth/forgotPasswords", "POST", { email: value });
        session.recovery = {
          email: value,
          verified: false,
          expires: Date.now() + 10 * 60 * 1000,
        };
        return;
      }
      if (!session.recovery || session.recovery.expires < Date.now())
        throw new CommerceError("Request a new reset code first.");
      if (action === "verify-reset") {
        const resetCode = text(body.resetCode, "reset code", 12, 4);
        if (!/^\d+$/.test(resetCode))
          throw new CommerceError("Enter the numeric reset code.");
        await call("auth/verifyResetCode", "POST", { resetCode });
        session.recovery.verified = true;
        return;
      }
      if (!session.recovery.verified)
        throw new CommerceError("Verify your reset code first.");
      if (body.newPassword !== body.rePassword)
        throw new CommerceError("The passwords must match.");
      await call("auth/resetPassword", "PUT", {
        email: session.recovery.email,
        newPassword: password(body.newPassword),
      });
      delete session.recovery;
    },
    async profile(body, session) {
      const data = {
        name: text(body.name, "name", 80, 2),
        email: email(body.email),
        phone: phone(body.phone),
      };
      await call("users/updateMe/", "PUT", data, session.token);
      session.user = { ...session.user, ...data };
    },
    async password(body, session) {
      const data = {
        currentPassword: password(body.currentPassword),
        password: password(body.password),
        rePassword: password(body.rePassword),
      };
      if (data.password !== data.rePassword)
        throw new CommerceError("The passwords must match.");
      await call("users/changeMyPassword", "PUT", data, session.token);
      // Reauthentication avoids relying on undocumented replacement-token behavior.
    },
    async wishlist(session) {
      return listData(
        await call("wishlist", "GET", undefined, session.token),
        product,
      );
    },
    async saveProduct(productId, remove, session) {
      id(productId);
      await call(
        remove ? `wishlist/${productId}` : "wishlist",
        remove ? "DELETE" : "POST",
        remove ? undefined : { productId },
        session.token,
      );
    },
    async addresses(session) {
      return listData(
        await call("addresses", "GET", undefined, session.token),
        address,
      );
    },
    async addAddress(body, session) {
      await call("addresses", "POST", addressBody(body), session.token);
    },
    async removeAddress(addressId, session) {
      const addresses = await this.addresses(session);
      if (!addresses.some((a) => a.id === id(addressId)))
        throw new CommerceError("Address not found in your account.", 403);
      await call(`addresses/${addressId}`, "DELETE", undefined, session.token);
    },
  };
}
