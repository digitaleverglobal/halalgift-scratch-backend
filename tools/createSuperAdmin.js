/**
 * Creates a superAdmin user, or promotes an existing user with the same email
 * to superAdmin (and resets its password). Safe to re-run.
 *
 * Usage:
 *   node tools/createSuperAdmin.js --email admin@example.com --phone 01700000000 \
 *     [--password "Secret123"] [--first "Super"] [--last "Admin"]
 *
 * When --password is left out a random one is generated and printed once.
 */
require("dotenv").config();

const crypto = require("crypto");
const db = require("../models");
const { ENUM_USER_ROLE } = require("../app/enums/user");

const args = process.argv.slice(2).reduce((acc, arg, i, all) => {
  if (arg.startsWith("--")) acc[arg.slice(2)] = all[i + 1];
  return acc;
}, {});

const generatePassword = () =>
  crypto.randomBytes(9).toString("base64").replace(/[+/=]/g, "x");

async function main() {
  const email = String(args.email || "").trim().toLowerCase();
  const phone = String(args.phone || "").trim();
  if (!email || !phone) {
    throw new Error("--email and --phone are required");
  }

  const password = args.password || generatePassword();
  await db.ready;

  const existing = await db.user.findOne({ where: { Email: email }, paranoid: false });
  if (existing) {
    if (existing.deletedAt) await existing.restore();
    existing.role = ENUM_USER_ROLE.SUPER_ADMIN;
    existing.status = "Active";
    existing.Password = password; // hashed by the beforeUpdate hook
    await existing.save();
    console.log(`UPDATED user #${existing.Id} (${email}) -> superAdmin`);
  } else {
    const user = await db.user.create({
      FirstName: args.first || "Super",
      LastName: args.last || "Admin",
      Email: email,
      Phone: phone,
      Password: password, // hashed by the beforeCreate hook
      role: ENUM_USER_ROLE.SUPER_ADMIN,
      status: "Active",
    });
    console.log(`CREATED superAdmin #${user.Id} (${email})`);
  }

  if (!args.password) console.log(`Password: ${password}`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
