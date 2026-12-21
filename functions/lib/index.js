"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.obrasReceitaPlano = exports.finComprasPrecos = exports.finCompras = exports.finAssistenteExcluir = exports.finAssistenteConversa = exports.finAssistenteConversas = exports.finAssistentePerguntar = exports.finDigitacaoImportar = exports.finPrevisaoSalvar = exports.finMedicoesSalvar = exports.finDigitacaoListar = exports.finLancamentos = exports.finConsulta = exports.finDefinirVigente = exports.finCarregarPlanilha = exports.finCarregarRazao = exports.finAutorizarCarga = exports.aiGenerateContent = exports.hcFetchEmployees = exports.hcFetchOvertime = exports.auditSSMAEvidenceWrite = exports.auditSSMAMonthlyTargetWrite = exports.auditSSMAInspectionEventUpdate = exports.auditSSMAInspectionEventCreate = exports.adminBackfillUserDirectory = exports.syncUserDirectory = exports.adminBackfillUserProfiles = exports.adminRevokeSessions = exports.adminGeneratePasswordResetLink = exports.adminDeleteUser = exports.adminEnableUser = exports.adminDisableUser = exports.adminCreateUserInvite = exports.ssmaCreateForemanAccount = void 0;
const functions = require("firebase-functions");
const admin = require("firebase-admin");
admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();
// --- Helper Functions ---
/**
 * Verifies if the caller is an IAM Admin or Super Admin.
 */
async function verifyAdmin(context) {
    if (!context.auth) {
        throw new functions.https.HttpsError("unauthenticated", "O usuário deve estar logado.");
    }
    const uid = context.auth.uid;
    const email = context.auth.token.email || "unknown";
    const profileSnap = await db.collection("user_profiles").doc(uid).get();
    const profile = profileSnap.data();
    if (!profile) {
        throw new functions.https.HttpsError("permission-denied", "Perfil de usuário não encontrado.");
    }
    // Mesmo critério de isIAMAdmin() nas regras do Firestore: só super admin e admin do IAM
    // administram contas. Administrador CH não (decisão de 31/10/2026).
    const isSuperAdmin = profile.isSuperAdmin === true;
    const isIamAdmin = profile.modules?.commercial?.role === 'IAM_ADMIN';
    if (!isSuperAdmin && !isIamAdmin) {
        throw new functions.https.HttpsError("permission-denied", "Acesso negado. Requer permissão de Administrador IAM.");
    }
    return { uid, email };
}
/**
 * Logs an audit event to the database.
 */
async function logAudit(type, actorUid, actorEmail, targetUid, targetEmail, extra) {
    await db.collection("audit_logs").add({
        type,
        actorUid,
        actorEmail,
        targetUid,
        targetEmail,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        ...extra
    });
}
// --- Cloud Functions ---
exports.ssmaCreateForemanAccount = functions.https.onCall(async (data, context) => {
    if (!context.auth)
        throw new functions.https.HttpsError("unauthenticated", "O usuário deve estar logado.");
    const adminUid = context.auth.uid;
    const adminEmail = context.auth.token.email || "unknown";
    const profileSnap = await db.collection("user_profiles").doc(adminUid).get();
    const profile = profileSnap.data();
    if (!profile)
        throw new functions.https.HttpsError("permission-denied", "Perfil não encontrado.");
    const isSuperAdmin = profile.isSuperAdmin === true;
    const ssmaRole = profile.modules?.ssma?.role;
    if (!isSuperAdmin && ssmaRole !== 'SSMA_ADMIN' && ssmaRole !== 'SSMA_MANAGER' && ssmaRole !== 'Gerente de SSMA') {
        throw new functions.https.HttpsError("permission-denied", "Acesso negado. Requer permissão de Gestor de SSMA.");
    }
    const { name, cpf, password } = data;
    if (!name || !cpf || !password)
        throw new functions.https.HttpsError("invalid-argument", "Nome, CPF e Senha são obrigatórios.");
    const cleanCpf = cpf.replace(/[^\d]/g, '');
    if (cleanCpf.length !== 11)
        throw new functions.https.HttpsError("invalid-argument", "CPF inválido.");
    const fakeEmail = `${cleanCpf}@encarregado.dr`;
    try {
        const newAuthUser = await auth.createUser({
            email: fakeEmail,
            password: password,
            displayName: name,
            disabled: false,
        });
        const newProfile = {
            uid: newAuthUser.uid,
            email: fakeEmail,
            displayName: name,
            jobTitle: "Encarregado",
            status: "active",
            modules: {
                ssma: { enabled: true, role: 'SSMA_FOREMAN' }
            },
            createdAt: new Date().toISOString(),
            createdBy: adminUid,
            updatedAt: new Date().toISOString(),
            updatedBy: adminUid
        };
        await db.collection("user_profiles").doc(newAuthUser.uid).set(newProfile);
        await logAudit("SSMA_FOREMAN_CREATED", adminUid, adminEmail, newAuthUser.uid, fakeEmail);
        return { uid: newAuthUser.uid, status: "active" };
    }
    catch (error) {
        console.error("Erro no ssmaCreateForemanAccount:", error);
        throw new functions.https.HttpsError("internal", error.message || "Erro ao criar encarregado.");
    }
});
exports.adminCreateUserInvite = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    // Validate inputs
    const { email, displayName, jobTitle, modules } = data;
    if (!email || !displayName) {
        throw new functions.https.HttpsError("invalid-argument", "Email e Nome são obrigatórios.");
    }
    try {
        // Create user in Auth
        const newAuthUser = await auth.createUser({
            email,
            displayName,
            disabled: false,
        });
        // Generate password reset link for the invite
        const passwordResetLink = await auth.generatePasswordResetLink(email);
        // Create user profile in Firestore
        const newProfile = {
            uid: newAuthUser.uid,
            email,
            displayName,
            jobTitle: jobTitle || "",
            status: "invited",
            modules: modules || {
                commercial: { enabled: false, role: 'COMMERCIAL_VIEWER' },
                human_capital: { enabled: false, role: 'CH_AUDITOR_VIEWER', scope: { type: 'ALL' } },
                construction: { enabled: false, role: 'CONSTRUCTION_VIEWER' }
            },
            createdAt: new Date().toISOString(),
            createdBy: adminUser.uid,
            updatedAt: new Date().toISOString(),
            updatedBy: adminUser.uid
        };
        await db.collection("user_profiles").doc(newAuthUser.uid).set(newProfile);
        // Audit log
        await logAudit("USER_INVITED", adminUser.uid, adminUser.email, newAuthUser.uid, email);
        return { uid: newAuthUser.uid, status: "invited", passwordResetLink };
    }
    catch (error) {
        console.error("Erro no adminCreateUserInvite:", error);
        throw new functions.https.HttpsError("internal", error.message || "Erro ao criar usuário.");
    }
});
exports.adminDisableUser = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    const { uid, reason } = data;
    if (!uid)
        throw new functions.https.HttpsError("invalid-argument", "UID é obrigatório.");
    try {
        const targetUser = await auth.getUser(uid);
        await auth.updateUser(uid, { disabled: true });
        await auth.revokeRefreshTokens(uid);
        await db.collection("user_profiles").doc(uid).update({
            status: "disabled",
            disabledAt: new Date().toISOString(),
            disabledBy: adminUser.uid,
            disableReason: reason || "Revogado pelo administrador",
            updatedAt: new Date().toISOString(),
            updatedBy: adminUser.uid
        });
        await logAudit("USER_DISABLED", adminUser.uid, adminUser.email, uid, targetUser.email || "unknown", { reason });
        return { success: true };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
exports.adminEnableUser = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    const { uid } = data;
    if (!uid)
        throw new functions.https.HttpsError("invalid-argument", "UID é obrigatório.");
    try {
        const targetUser = await auth.getUser(uid);
        await auth.updateUser(uid, { disabled: false });
        await db.collection("user_profiles").doc(uid).update({
            status: "active",
            disabledAt: admin.firestore.FieldValue.delete(),
            disabledBy: admin.firestore.FieldValue.delete(),
            disableReason: admin.firestore.FieldValue.delete(),
            updatedAt: new Date().toISOString(),
            updatedBy: adminUser.uid
        });
        await logAudit("USER_ENABLED", adminUser.uid, adminUser.email, uid, targetUser.email || "unknown");
        return { success: true };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
exports.adminDeleteUser = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    const { uid } = data;
    if (!uid)
        throw new functions.https.HttpsError("invalid-argument", "UID é obrigatório.");
    try {
        const targetUser = await auth.getUser(uid);
        await auth.deleteUser(uid);
        await db.collection("user_profiles").doc(uid).delete();
        // Ignore avatar deleting for now as safe-fallback
        await logAudit("USER_DELETED", adminUser.uid, adminUser.email, uid, targetUser.email || "unknown");
        return { success: true };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
exports.adminGeneratePasswordResetLink = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    const { email } = data;
    if (!email)
        throw new functions.https.HttpsError("invalid-argument", "Email é obrigatório.");
    try {
        const targetUser = await auth.getUserByEmail(email);
        const link = await auth.generatePasswordResetLink(email);
        await logAudit("PASSWORD_RESET_LINK_CREATED", adminUser.uid, adminUser.email, targetUser.uid, email);
        return { link };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
exports.adminRevokeSessions = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    const { uid } = data;
    if (!uid)
        throw new functions.https.HttpsError("invalid-argument", "UID é obrigatório.");
    try {
        const targetUser = await auth.getUser(uid);
        await auth.revokeRefreshTokens(uid);
        await logAudit("SESSIONS_REVOKED", adminUser.uid, adminUser.email, uid, targetUser.email || "unknown");
        return { success: true };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
exports.adminBackfillUserProfiles = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    if (adminUser.email !== 'antonio.silva@grupodr.com.br') {
        throw new functions.https.HttpsError("permission-denied", "Operação restrita.");
    }
    try {
        const snapshot = await db.collection("user_profiles").get();
        const batch = db.batch();
        let migratedCount = 0;
        snapshot.docs.forEach((docSnap) => {
            const profile = docSnap.data();
            let changed = false;
            if (!profile.status) {
                profile.status = "active";
                changed = true;
            }
            if (profile.email === 'antonio.silva@grupodr.com.br' && !profile.isSuperAdmin) {
                profile.isSuperAdmin = true;
                changed = true;
            }
            if (changed) {
                batch.update(docSnap.ref, {
                    status: profile.status,
                    isSuperAdmin: profile.isSuperAdmin ?? false,
                    updatedAt: new Date().toISOString()
                });
                migratedCount++;
            }
        });
        if (migratedCount > 0) {
            await batch.commit();
        }
        await logAudit("MIGRATION", adminUser.uid, adminUser.email, "system", "all", { type: "backfill_status", count: migratedCount });
        return { success: true, migratedCount };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
/**
 * Triggers when a user_profile is created, updated, or deleted.
 * Keeps the user_directory collection in sync with safe, display-only data.
 */
exports.syncUserDirectory = functions.firestore
    .document('user_profiles/{uid}')
    .onWrite(async (change, context) => {
    const uid = context.params.uid;
    const directoryRef = db.collection('user_directory').doc(uid);
    // If deleted, remove from directory
    if (!change.after.exists) {
        await directoryRef.delete();
        return null;
    }
    const profile = change.after.data();
    // Ensure we have minimal valid data to sync
    if (!profile || !profile.email) {
        console.warn(`Profile ${uid} is malformed. Skipping directory sync.`);
        return null;
    }
    // Extract minimal safe fields
    const directoryData = {
        uid: uid,
        email: profile.email,
        displayName: profile.displayName || profile.email.split('@')[0] || "Usuário",
        jobTitle: profile.jobTitle || null,
        avatarUrl: profile.avatarUrl || null,
        status: profile.status || "active", // fallback for legacy
        modules: {
            commercial: {
                enabled: profile.modules?.commercial?.enabled || false
            }
        },
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    // Upsert into directory without deleting unrecognized fields, but we overwrite what matters
    await directoryRef.set(directoryData, { merge: true });
    return null;
});
/**
 * Callable function to manually backfill the new user_directory collection
 * reading from all existing user_profiles. One-time use mostly.
 */
exports.adminBackfillUserDirectory = functions.https.onCall(async (data, context) => {
    const adminUser = await verifyAdmin(context);
    try {
        const snapshot = await db.collection("user_profiles").get();
        let migratedCount = 0;
        let batch = db.batch();
        let batchCount = 0;
        for (const docSnap of snapshot.docs) {
            const profile = docSnap.data();
            const directoryRef = db.collection("user_directory").doc(docSnap.id);
            const directoryData = {
                uid: docSnap.id,
                email: profile.email,
                displayName: profile.displayName || profile.email.split('@')[0] || "Usuário",
                jobTitle: profile.jobTitle || null,
                avatarUrl: profile.avatarUrl || null,
                status: profile.status || "active",
                modules: {
                    commercial: {
                        enabled: profile.modules?.commercial?.enabled || false
                    }
                },
                updatedAt: admin.firestore.FieldValue.serverTimestamp()
            };
            batch.set(directoryRef, directoryData, { merge: true });
            migratedCount++;
            batchCount++;
            // Firestore batches are limited to 500 operations
            if (batchCount === 450) {
                await batch.commit();
                batch = db.batch();
                batchCount = 0;
            }
        }
        if (batchCount > 0) {
            await batch.commit();
        }
        await logAudit("MIGRATION_USER_DIRECTORY", adminUser.uid, adminUser.email, "system", "all", { count: migratedCount });
        return { success: true, count: migratedCount, message: `O diretório foi sincronizado com sucesso (${migratedCount} perfis).` };
    }
    catch (error) {
        throw new functions.https.HttpsError("internal", error.message);
    }
});
async function getSSMAActor(uid) {
    if (!uid) {
        return { uid: "system", displayName: "System", role: "SYSTEM" };
    }
    const profileSnap = await db.collection("user_profiles").doc(uid).get();
    const profile = profileSnap.data();
    return {
        uid,
        displayName: profile?.displayName || profile?.email || uid,
        role: profile?.modules?.ssma?.role || "UNKNOWN"
    };
}
async function writeSSMAAuditLog(params) {
    const actor = await getSSMAActor(params.actorUid);
    await db.collection("ssma_audit_logs").add({
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        entityLabelSnapshot: params.entityLabelSnapshot || null,
        before: params.before || null,
        after: params.after || null,
        reason: params.reason || null,
        regionalId: params.regionalId || null,
        costCenterId: params.costCenterId || null,
        competence: params.competence || null,
        performedAt: new Date().toISOString(),
        performedBy: actor.uid,
        performedByNameSnapshot: actor.displayName,
        performedByRoleSnapshot: actor.role,
        source: "cloud_function"
    });
}
exports.auditSSMAInspectionEventCreate = functions.firestore
    .document("ssma_inspection_events/{eventId}")
    .onCreate(async (snap, context) => {
    const after = snap.data();
    await writeSSMAAuditLog({
        action: "CREATE",
        entityType: "INSPECTION_EVENT",
        entityId: context.params.eventId,
        entityLabelSnapshot: `${after.inspectionType || "INSPECTION"} - ${after.costCenterCodeSnapshot || after.costCenterId || ""}`,
        actorUid: after.createdBy,
        after,
        regionalId: after.regionalId,
        costCenterId: after.costCenterId,
        competence: after.competence
    });
});
exports.auditSSMAInspectionEventUpdate = functions.firestore
    .document("ssma_inspection_events/{eventId}")
    .onUpdate(async (change, context) => {
    const before = change.before.data();
    const after = change.after.data();
    await writeSSMAAuditLog({
        action: after.status === "CANCELLED" && before.status !== "CANCELLED" ? "CANCEL" : "UPDATE",
        entityType: "INSPECTION_EVENT",
        entityId: context.params.eventId,
        entityLabelSnapshot: `${after.inspectionType || "INSPECTION"} - ${after.costCenterCodeSnapshot || after.costCenterId || ""}`,
        actorUid: after.updatedBy || after.cancelledBy,
        before,
        after,
        reason: after.cancelReason || null,
        regionalId: after.regionalId,
        costCenterId: after.costCenterId,
        competence: after.competence
    });
});
exports.auditSSMAMonthlyTargetWrite = functions.firestore
    .document("ssma_monthly_targets/{targetId}")
    .onWrite(async (change, context) => {
    if (!change.after.exists)
        return;
    const before = change.before.exists ? change.before.data() : undefined;
    const after = change.after.data();
    if (!after)
        return;
    await writeSSMAAuditLog({
        action: before ? "UPDATE" : "CREATE",
        entityType: "MONTHLY_TARGET",
        entityId: context.params.targetId,
        entityLabelSnapshot: `Meta ${after.competence || ""} - ${after.employeeNameSnapshot || after.employeeUid || ""}`,
        actorUid: after.updatedBy || after.createdBy,
        before,
        after,
        competence: after.competence
    });
});
exports.auditSSMAEvidenceWrite = functions.firestore
    .document("ssma_evidences/{evidenceId}")
    .onWrite(async (change, context) => {
    if (!change.after.exists)
        return;
    const before = change.before.exists ? change.before.data() : undefined;
    const after = change.after.data();
    if (!after)
        return;
    await writeSSMAAuditLog({
        action: before ? (before.active !== false && after.active === false ? "DISABLE" : "UPDATE") : "CREATE",
        entityType: "EVIDENCE",
        entityId: context.params.evidenceId,
        entityLabelSnapshot: after.fileName || context.params.evidenceId,
        actorUid: after.updatedBy || after.uploadedBy,
        before,
        after,
        regionalId: after.regionalId,
        costCenterId: after.costCenterId,
        competence: after.competence
    });
});
// Capital Humano: consulta TOTVS pelo servidor (senha no Secret Manager).
var hcTotvs_1 = require("./hcTotvs");
Object.defineProperty(exports, "hcFetchOvertime", { enumerable: true, get: function () { return hcTotvs_1.hcFetchOvertime; } });
Object.defineProperty(exports, "hcFetchEmployees", { enumerable: true, get: function () { return hcTotvs_1.hcFetchEmployees; } });
var aiGateway_1 = require("./aiGateway");
Object.defineProperty(exports, "aiGenerateContent", { enumerable: true, get: function () { return aiGateway_1.aiGenerateContent; } });
var financeiro_1 = require("./financeiro");
Object.defineProperty(exports, "finAutorizarCarga", { enumerable: true, get: function () { return financeiro_1.finAutorizarCarga; } });
Object.defineProperty(exports, "finCarregarRazao", { enumerable: true, get: function () { return financeiro_1.finCarregarRazao; } });
var financeiroPlanilhas_1 = require("./financeiroPlanilhas");
Object.defineProperty(exports, "finCarregarPlanilha", { enumerable: true, get: function () { return financeiroPlanilhas_1.finCarregarPlanilha; } });
Object.defineProperty(exports, "finDefinirVigente", { enumerable: true, get: function () { return financeiroPlanilhas_1.finDefinirVigente; } });
var financeiroConsulta_1 = require("./financeiroConsulta");
Object.defineProperty(exports, "finConsulta", { enumerable: true, get: function () { return financeiroConsulta_1.finConsulta; } });
Object.defineProperty(exports, "finLancamentos", { enumerable: true, get: function () { return financeiroConsulta_1.finLancamentos; } });
var financeiroDigitacao_1 = require("./financeiroDigitacao");
Object.defineProperty(exports, "finDigitacaoListar", { enumerable: true, get: function () { return financeiroDigitacao_1.finDigitacaoListar; } });
Object.defineProperty(exports, "finMedicoesSalvar", { enumerable: true, get: function () { return financeiroDigitacao_1.finMedicoesSalvar; } });
Object.defineProperty(exports, "finPrevisaoSalvar", { enumerable: true, get: function () { return financeiroDigitacao_1.finPrevisaoSalvar; } });
Object.defineProperty(exports, "finDigitacaoImportar", { enumerable: true, get: function () { return financeiroDigitacao_1.finDigitacaoImportar; } });
var financeiroAssistente_1 = require("./financeiroAssistente");
Object.defineProperty(exports, "finAssistentePerguntar", { enumerable: true, get: function () { return financeiroAssistente_1.finAssistentePerguntar; } });
Object.defineProperty(exports, "finAssistenteConversas", { enumerable: true, get: function () { return financeiroAssistente_1.finAssistenteConversas; } });
Object.defineProperty(exports, "finAssistenteConversa", { enumerable: true, get: function () { return financeiroAssistente_1.finAssistenteConversa; } });
Object.defineProperty(exports, "finAssistenteExcluir", { enumerable: true, get: function () { return financeiroAssistente_1.finAssistenteExcluir; } });
var financeiroCompras_1 = require("./financeiroCompras");
Object.defineProperty(exports, "finCompras", { enumerable: true, get: function () { return financeiroCompras_1.finCompras; } });
Object.defineProperty(exports, "finComprasPrecos", { enumerable: true, get: function () { return financeiroCompras_1.finComprasPrecos; } });
var obrasFinanceiro_1 = require("./obrasFinanceiro");
Object.defineProperty(exports, "obrasReceitaPlano", { enumerable: true, get: function () { return obrasFinanceiro_1.obrasReceitaPlano; } });
//# sourceMappingURL=index.js.map