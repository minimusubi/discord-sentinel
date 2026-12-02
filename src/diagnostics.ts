export interface DiagnosticDetails {
	[key: string]: string | number | undefined;
}

export interface Logger {
	error(diagnostic: string, details?: DiagnosticDetails): unknown;
}

export function safeErrorFields(error: unknown): {
	code?: number;
	status?: number;
} {
	// SDK errors can include arbitrary text and request data. Only log numeric codes.
	const details: { code?: number; status?: number } = {};
	const fields = error as
		{ code?: unknown; status?: unknown } | null | undefined;
	const code = fields?.code;
	const status = fields?.status;
	if (typeof code === 'number' && Number.isSafeInteger(code)) {
		details.code = code;
	}
	if (typeof status === 'number' && Number.isSafeInteger(status)) {
		details.status = status;
	}
	return details;
}

export async function logFailure(
	logger: Logger,
	diagnostic: string,
	details?: DiagnosticDetails,
) {
	try {
		await logger.error(diagnostic, details);
	} catch {
		// Diagnostic failures must not reject the Discord event listener.
	}
}
