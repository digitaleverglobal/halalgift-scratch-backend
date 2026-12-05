/**
 * Creates a superAdmin user, or turns an existing account with the same email
 * into one (restoring it if it was soft-deleted, activating it, and setting the
 * given password). The password is hashed by the User model's hooks.
 *
 * Usage:
 *   node tools/createSuperAdmin.js <email> <password> <phone> [firstName] [lastName]
 * or with env vars:
 *   SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=... SUPERADMIN_PHONE=... node tools/createSuperAdmin.js
 */
require("dotenv").config();

const db = require("../models");
const { ENUM_USER_ROLE } = require("../app/enums/user");

const [argEmail, argPassword, argPhone, argFirst, argLast] = process.argv.slice(2);
const Email = String(argEmail || process.env.SUPERADMIN_EMAIL || "").trim().toLowerCase();
const Password = String(argPassword || process.env.SUPERADMIN_PASSWORD || "");
const Phone = String(argPhone || process.env.SUPERADMIN_PHONE || "").trim();
const FirstName = argFirst || process.env.SUPERADMIN_FIRST_NAME || "Super";
const LastName = argLast || process.env.SUPERADMIN_LAST_NAME || "Admin";

async function main() {
  if (!Email || !Password || !Phone) {
    console.error(
      "Usage: node tools/createSuperAdmin.js <email> <password> <phone> [firstName] [lastName]",
    );
    process.exit(1);
  }
  if (Password.length < 8) {
    console.warn("WARNING: password is shorter than 8 characters; change it after login.");
  }

  await db.ready;
  const User = db.user;

  const existing = await User.findOne({ where: { Email }, paranoid: false });
  if (existing) {
    if (existing.deletedAt) await existing.restore();
    existing.role = ENUM_USER_ROLE.SUPER_ADMIN;
    existing.status = "Active";
    existing.Password = Password;
    if (!existing.Phone) existing.Phone = Phone;
    await existing.save();
    console.log(`UPDATED  ${Email} (Id ${existing.Id}) is now superAdmin`);
  } else {
    const user = await User.create({
      FirstName,
      LastName,
      Email,
      Password,
      Phone,
      role: ENUM_USER_ROLE.SUPER_ADMIN,
      status: "Active",
    });
    console.log(`CREATED  ${Email} (Id ${user.Id}) as superAdmin`);
  }

  await db.sequelize.close();
  process.exit(0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
