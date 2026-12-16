/**
 * Unit tests of the Microsoft identity rules (KAN-38): the stored provider
 * identity ("<tid>:<oid>") and the trustworthy email rule deciding when an
 * existing account may be linked automatically by email.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	MICROSOFT_CONSUMER_TENANT_ID,
	type MicrosoftIdentity,
	microsoftProviderUserId,
	trustedMicrosoftEmail,
	untrustedEmailReason,
} from "../../src/domain/entities/microsoft-identity.js";

const WORK_TENANT = "11111111-2222-3333-4444-555555555555";

/** A work account identity, overridable. */
function identity(
	overrides: Partial<MicrosoftIdentity> = {},
): MicrosoftIdentity {
	return {
		tenantId: WORK_TENANT,
		objectId: "AAAAAAAA-0000-0000-0000-000000000001",
		email: "someone@company.test",
		emailDomainOwnerVerified: false,
		...overrides,
	};
}

describe("microsoftProviderUserId", () => {
	it("combines the tenant and the object id, lower-cased", () => {
		assert.equal(
			microsoftProviderUserId(
				identity({ tenantId: WORK_TENANT.toUpperCase() }),
			),
			`${WORK_TENANT}:aaaaaaaa-0000-0000-0000-000000000001`,
		);
	});

	it("gives two tenants different identities for the same object id", () => {
		assert.notEqual(
			microsoftProviderUserId(identity()),
			microsoftProviderUserId(
				identity({ tenantId: MICROSOFT_CONSUMER_TENANT_ID }),
			),
		);
	});
});

describe("trustedMicrosoftEmail", () => {
	it("trusts a work account whose tenant verified the domain (xms_edov)", () => {
		assert.equal(
			trustedMicrosoftEmail(identity({ emailDomainOwnerVerified: true })),
			"someone@company.test",
		);
	});

	it("trusts a personal Microsoft account, whatever xms_edov says", () => {
		assert.equal(
			trustedMicrosoftEmail(
				identity({
					tenantId: MICROSOFT_CONSUMER_TENANT_ID.toUpperCase(),
					email: " someone@outlook.test ",
				}),
			),
			"someone@outlook.test",
		);
	});

	it("never trusts a work account without domain verification", () => {
		assert.equal(trustedMicrosoftEmail(identity()), null);
		assert.equal(untrustedEmailReason(identity()), "unverified_email");
	});

	it("never trusts a missing or blank email", () => {
		for (const email of [null, "", "   "]) {
			const candidate = identity({ email, emailDomainOwnerVerified: true });
			assert.equal(trustedMicrosoftEmail(candidate), null);
			assert.equal(untrustedEmailReason(candidate), "missing_email");
		}
		assert.equal(
			trustedMicrosoftEmail(
				identity({ email: null, tenantId: MICROSOFT_CONSUMER_TENANT_ID }),
			),
			null,
		);
	});
});
