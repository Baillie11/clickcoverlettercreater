const billing = require('./billing');
const { randomUUID } = require('node:crypto');
const { rows, transaction } = require('../admin/db');
const { wrap } = require('../admin/security');
const { bad, text } = require('../jobs/listing');
const { parseJson } = require('../jobs/store');
const { administrators, uuid, email, canManage, canAssign, canReadClient } = require('./policy');

const memberFields = 'user_id AS userId,unit_id AS unitId,role,active';
async function audit(db, org, actor, action, target, actorType = 'member') {
  await db.execute('INSERT INTO vp_org_events (org_id,actor_id,actor_type,action,target_id) VALUES (?,?,?,?,?)',
    [org, actor, actorType, action, target]);
}

async function organisation(db, org, lock = false) {
  if (!uuid.test(org || '')) throw bad('Organisation not found.', 404);
  const [result] = await rows(db, 'SELECT id,name FROM vp_organisations WHERE id=?' + (lock ? ' FOR UPDATE' : ''), [org]);
  if (!result) throw bad('Organisation not found.', 404);
  return result;
}

async function member(db, org, user) {
  return (await rows(db, 'SELECT ' + memberFields + ' FROM vp_org_members m WHERE m.org_id=? AND m.user_id=? AND EXISTS (SELECT 1 FROM users u WHERE u.id=m.user_id)', [org, user]))[0];
}

async function unit(db, org, id) {
  if (!uuid.test(id || '')) throw bad('Choose a location or group in this organisation.');
  const [record] = await rows(db, 'SELECT id,name,type FROM vp_org_units WHERE org_id=? AND id=?', [org, id]);
  if (!record) throw bad('Location or group not found.', 404);
  return record;
}

async function invite(db, org, unitId, role, address, actor, actorType) {
  const [recipient] = await rows(db, 'SELECT id,username FROM users WHERE username=?', [address]);
  if (!recipient || recipient.username.toLowerCase() !== address) throw bad('Ask the recipient to create their VitaePro account before inviting them.', 409);
  if ((await member(db, org, recipient.id))?.active) throw bad('That account is already an active member.', 409);
  const [existing] = await rows(db, `SELECT id FROM vp_org_invites WHERE org_id=? AND recipient_id=?
    AND status='pending' AND expires_at>UTC_TIMESTAMP(3) LIMIT 1`, [org, recipient.id]);
  if (existing) throw bad('This account already has a pending invitation for the organisation.', 409);
  const id = randomUUID();
  await db.execute(`INSERT INTO vp_org_invites (id,org_id,unit_id,email,recipient_id,role,expires_at) VALUES (?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))`,
    [id, org, unitId, address, recipient.id, role]);
  await audit(db, org, actor, 'invited.' + role, id, actorType);
  return id;
}

function mountPlatformAgencies(router, pool, auth) {
  const permit = auth.permit('super');
  const root = '/api/agencies';
  router.get('/api/agency-plans', permit, wrap(async (_req, res) => res.json({
    testMode: billing.testMode(), plans: await billing.plans(pool)
  })));
  router.put('/api/agency-plans/:id', permit, wrap(async (req, res) => {
    if (!billing.testMode()) throw bad('Agency test billing is unavailable.', 503);
    const next = billing.planInput(req.body);
    if (!Number.isInteger(req.body.revision) || req.body.revision < 1) throw bad("A valid plan revision is required.");
    await transaction(pool, async db => {
      const [result] = await db.execute(`UPDATE vp_agency_plans SET name=?,price_cents=?,limits_json=?,enabled=?,revision=revision+1
        WHERE id=? AND revision=?`,
        [next.name,next.priceCents,JSON.stringify(next.limits),Number(next.enabled),req.params.id,req.body.revision]);
      if (!result.affectedRows) throw bad('Plan changed. Refresh before saving.', 409);
      await db.execute("INSERT INTO vp_audit (actor,action,target,created_at) VALUES (?,'agency.test-plan.updated',?,UTC_TIMESTAMP())",
        [req.admin.admin_id, req.params.id]);
    });
    res.sendStatus(204);
  }));
  router.get(root, permit, wrap(async (_req, res) => {
    const organisations = await rows(pool, `SELECT o.id,o.name,
      (SELECT COUNT(*) FROM vp_org_members m WHERE m.org_id=o.id AND m.active=1) AS members
      FROM vp_organisations o ORDER BY o.name,o.id LIMIT 200`);
    res.json({ organisations });
  }));
  router.post(root, permit, wrap(async (req, res) => {
    const name = text(req.body?.name, 'Organisation name', 180, true);
    const address = email(req.body?.email);
    const id = randomUUID();
    await transaction(pool, async db => {
      await db.execute('INSERT INTO vp_organisations (id,name) VALUES (?,?)', [id, name]);
      await audit(db, id, req.admin.admin_id, 'organisation.created', id, 'platform');
      await invite(db, id, null, 'org-admin', address, req.admin.admin_id, 'platform');
    });
    res.status(201).json({ id });
  }));
  router.get(root + '/:org/administrators', permit, wrap(async (req, res) => {
    const org = req.params.org;
    await organisation(pool, org);
    const administrators = await rows(pool, `SELECT m.user_id AS userId,u.username FROM vp_org_members m
      JOIN users u ON u.id=m.user_id WHERE m.org_id=? AND m.role='org-admin' AND m.active=1 ORDER BY u.username`, [org]);
    res.json({ administrators });
  }));
  router.delete(root + '/:org/administrators/:id', permit, wrap(async (req, res) => {
    const org = req.params.org;
    await transaction(pool, async db => {
      await organisation(db, org, true);
      const target = await member(db, org, req.params.id);
      if (!target?.active || target.role !== 'org-admin') throw bad('Organisation administrator not found.', 404);
      const [remaining] = await rows(db, `SELECT COUNT(*) AS total FROM vp_org_members m JOIN users u ON u.id=m.user_id
        WHERE m.org_id=? AND m.role='org-admin' AND m.active=1 AND m.user_id<>?`, [org, target.userId]);
      if (!remaining.total) throw bad('At least one active organisation administrator must remain.', 409);
      await db.execute('UPDATE vp_org_members SET active=0 WHERE org_id=? AND user_id=?', [org, target.userId]);
      await audit(db, org, req.admin.admin_id, 'organisation-admin.revoked', target.userId, 'platform');
    });
    res.sendStatus(204);
  }));
  router.post(root + '/:org/invite-admin', permit, wrap(async (req, res) => {
    const address = email(req.body?.email);
    await transaction(pool, async db => {
      await organisation(db, req.params.org, true);
      await invite(db, req.params.org, null, 'org-admin', address, req.admin.admin_id, 'platform');
    });
    res.sendStatus(204);
  }));
}

function mountAgencies(app, { getPool, authenticate }) {
  const root = '/api/agency';
  const signed = handler => async (req, res, next) => {
    try {
      const user = (await authenticate(req))?.user;
      if (!user?.id) return res.status(401).json({ error: 'Sign in to access agency workspaces.' });
      const pool = getPool();
      if (!pool) return res.status(503).json({ error: 'Agency storage is unavailable.' });
      await handler(req, res, pool, user);
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') return res.status(503).json({ error: 'Agency storage is unavailable.' });
      next(error);
    }
  };
  const workspace = root + '/organisations/:org';
  const orgRoute = (fn, { roles = null } = {}) => signed(async (req, res, pool, user) => {
    const result = await transaction(pool, async db => {
      const org = req.params.org;
      const found = await organisation(db, org, true);
      const actor = await member(db, org, user.id);
      if (!actor?.active) throw bad('Organisation not found.', 404);
      if (roles && !roles.includes(actor.role)) throw bad('Your role cannot perform this action.', 403);
      return fn(req, db, org, actor, found);
    });
    if (result === undefined) res.sendStatus(204);
    else res.json(result);
  });

  app.get(root, signed(async (_req, res, pool, user) => {
    const memberships = await rows(pool, `SELECT o.id,o.name,m.role,m.unit_id AS unitId,u.name AS unitName
      FROM vp_org_members m JOIN vp_organisations o ON o.id=m.org_id LEFT JOIN vp_org_units u ON u.id=m.unit_id AND u.org_id=m.org_id
      WHERE m.user_id=? AND m.active=1 ORDER BY o.name,o.id`, [user.id]);
    const invites = await rows(pool, `SELECT i.id,o.name,u.name AS unitName,i.role
      FROM vp_org_invites i JOIN vp_organisations o ON o.id=i.org_id LEFT JOIN vp_org_units u ON u.id=i.unit_id AND u.org_id=i.org_id
      WHERE i.recipient_id=? AND i.email=? AND i.status='pending' AND i.expires_at>UTC_TIMESTAMP(3) ORDER BY i.expires_at,i.id`,
    [user.id, String(user.username || '').toLowerCase()]);
    res.json({ memberships, invites });
  }));

  app.post(root + '/invitations/:id', signed(async (req, res, pool, user) => {
    const address = String(user.username || '').toLowerCase();
    const id = req.params.id;
    const decision = req.body?.decision;
    if (!uuid.test(id) || !['accepted','declined'].includes(decision)) throw bad('Choose an invitation decision.');
    await transaction(pool, async db => {
      const [candidate] = await rows(db, 'SELECT org_id AS org FROM vp_org_invites WHERE id=? AND recipient_id=? AND email=?', [id, user.id, address]);
      if (!candidate) throw bad('Invitation not found.', 404);
      await organisation(db, candidate.org, true);
      const [offer] = await rows(db, `SELECT role,unit_id AS unitId FROM vp_org_invites
        WHERE id=? AND recipient_id=? AND email=? AND status='pending' AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE`, [id, user.id, address]);
      if (!offer) throw bad('Invitation is no longer available.', 409);
      if (decision === 'accepted') {
        const previous = await member(db, candidate.org, user.id);
        if (previous?.active) throw bad('You are already an active member. Decline this invitation or ask the agency to review your membership.', 409);
        if (offer.role !== 'org-admin') await unit(db, candidate.org, offer.unitId);
        await billing.checkLicence(db, candidate.org, offer.role === 'client' ? 'clients' : 'staff');
        await db.execute(`INSERT INTO vp_org_members (org_id,user_id,unit_id,role) VALUES (?,?,?,?)
          ON DUPLICATE KEY UPDATE unit_id=VALUES(unit_id),role=VALUES(role),active=1`,
          [candidate.org, user.id, offer.unitId, offer.role]);
      }
      await db.execute('UPDATE vp_org_invites SET status=? WHERE id=?', [decision, id]);
      await audit(db, candidate.org, user.id, 'invitation.' + decision, id);
    });
    res.sendStatus(204);
  }));

  app.get(workspace, orgRoute(async (_req, db, org, actor, found) => {
    const manages = administrators.includes(actor.role);
    const scoped = actor.role !== 'org-admin';
    const units = await rows(db, 'SELECT id,name,type FROM vp_org_units WHERE org_id=?' +
      (scoped ? ' AND id=?' : '') + ' ORDER BY name,id', scoped ? [org, actor.unitId] : [org]);
    const people = manages ? await rows(db, `SELECT m.user_id AS userId,m.unit_id AS unitId,m.role,u.username
      FROM vp_org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=? AND m.active=1
      ${scoped ? 'AND m.unit_id=?' : ''} ORDER BY m.role,u.username LIMIT 500`, scoped ? [org, actor.unitId] : [org]) : [];
    const invitations = manages ? await rows(db, `SELECT id,email,role,unit_id AS unitId FROM vp_org_invites
      WHERE org_id=? AND status='pending' AND expires_at>UTC_TIMESTAMP(3)
      ${scoped ? "AND unit_id=? AND role IN ('consultant','client')" : "AND role<>'org-admin'"} ORDER BY expires_at,id`, scoped ? [org, actor.unitId] : [org]) : [];
    const assignmentFilter = actor.role === 'org-admin' ? '' :
      actor.role === 'manager' ? 'AND c.unit_id=?' : actor.role === 'consultant' ? 'AND a.consultant_id=?' : 'AND a.client_id=?';
    const assignmentArgs = !scoped ? [org] : [org, actor.role === 'manager' ? actor.unitId : actor.userId];
    const assignments = await rows(db, `SELECT a.consultant_id AS consultantId,a.client_id AS clientId,c.unit_id AS unitId,a.consent,
      uc.username AS consultantName,ul.username AS clientName
      FROM vp_org_assignments a JOIN vp_org_members c ON c.org_id=a.org_id AND c.user_id=a.consultant_id AND c.active=1 AND c.role='consultant'
      JOIN vp_org_members l ON l.org_id=a.org_id AND l.user_id=a.client_id AND l.active=1 AND l.role='client' AND l.unit_id=c.unit_id
      JOIN users uc ON uc.id=c.user_id JOIN users ul ON ul.id=l.user_id WHERE a.org_id=? ${assignmentFilter}
      ORDER BY uc.username,ul.username LIMIT 500`, assignmentArgs);
    return { organisation: found, role: actor.role, unitId: actor.unitId, units, members: people, invitations, assignments,
      permissions: { manageUnits: actor.role === 'org-admin', manageRoster: manages } };
  }));

  app.get(workspace + '/billing', orgRoute(async (_req, db, org) => billing.billingView(db, org), { roles: ['org-admin'] }));
  app.post(workspace + '/billing', orgRoute(async (req, db, org, actor) => {
    const result = await billing.transactBilling(db, org, req.body);
    if (!result.duplicate) await audit(db, org, actor.userId, 'test-billing.' + result.status, req.body.requestId);
    return { status: result.status };
  }, { roles: ['org-admin'] }));

  app.post(workspace + '/units', orgRoute(async (req, db, org, actor) => {
    const name = text(req.body?.name, 'Location or group name', 120, true);
    const type = req.body?.type;
    if (!['location','group'].includes(type)) throw bad('Choose location or group.');
    await billing.checkLicence(db, org, 'units');
    const id = randomUUID();
    try { await db.execute('INSERT INTO vp_org_units (id,org_id,name,type) VALUES (?,?,?,?)', [id, org, name, type]); }
    catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw bad('A unit with that name already exists.', 409);
      throw error;
    }
    await audit(db, org, actor.userId, 'unit.created', id);
    return { id };
  }, { roles: ['org-admin'] }));

  app.post(workspace + '/invitations', orgRoute(async (req, db, org, actor) => {
    const { role, unitId } = req.body || {};
    if (!canManage(actor, role, unitId)) throw bad('Your role cannot invite this member.', 403);
    await unit(db, org, unitId);
    return { id: await invite(db, org, unitId, role, email(req.body.email), actor.userId, 'member') };
  }, { roles: administrators }));

  app.delete(workspace + '/invitations/:id', orgRoute(async (req, db, org, actor) => {
    const [record] = await rows(db, "SELECT role,unit_id AS unitId FROM vp_org_invites WHERE org_id=? AND id=? AND status='pending'",
      [org, req.params.id]);
    if (!record || !canManage(actor, record.role, record.unitId)) throw bad('Invitation not found.', 404);
    await db.execute("UPDATE vp_org_invites SET status='revoked' WHERE org_id=? AND id=?", [org, req.params.id]);
    await audit(db, org, actor.userId, 'invitation.revoked', req.params.id);
  }, { roles: administrators }));

  app.delete(workspace + '/members/:id', orgRoute(async (req, db, org, actor) => {
    const target = await member(db, org, req.params.id);
    if (!target?.active || !canManage(actor, target.role, target.unitId)) throw bad('Member not found.', 404);
    await db.execute('DELETE FROM vp_org_assignments WHERE org_id=? AND (consultant_id=? OR client_id=?)',
      [org, target.userId, target.userId]);
    await db.execute('UPDATE vp_org_members SET active=0 WHERE org_id=? AND user_id=?', [org, target.userId]);
    await audit(db, org, actor.userId, 'membership.revoked', target.userId);
  }, { roles: administrators }));

  app.put(workspace + '/assignments', orgRoute(async (req, db, org, actor) => {
    const consultantId = text(req.body?.consultantId, 'Consultant', 255, true);
    const clientId = text(req.body?.clientId, 'Client', 255, true);
    const consultant = await member(db, org, consultantId);
    const client = await member(db, org, clientId);
    if (!canAssign(actor, consultant, client)) throw bad('Choose an active consultant and client in the same managed unit.', 403);
    const [result] = await db.execute('INSERT IGNORE INTO vp_org_assignments (org_id,consultant_id,client_id) VALUES (?,?,?)', [org, consultantId, clientId]);
    if (result.affectedRows) await audit(db, org, actor.userId, 'consultant.assigned', clientId);
  }, { roles: administrators }));

  app.delete(workspace + '/assignments/:consultant/:client', orgRoute(async (req, db, org, actor) => {
    const { consultant, client } = req.params;
    if (!canAssign(actor, await member(db, org, consultant), await member(db, org, client))) throw bad('Assignment not found.', 404);
    const [result] = await db.execute('DELETE FROM vp_org_assignments WHERE org_id=? AND consultant_id=? AND client_id=?', [org, consultant, client]);
    if (result.affectedRows) await audit(db, org, actor.userId, 'consultant.unassigned', client);
  }, { roles: administrators }));

  app.put(workspace + '/consent/:consultant', orgRoute(async (req, db, org, actor) => {
    const grant = req.body?.granted;
    if (typeof grant !== 'boolean') throw bad('Choose whether to share your career summary.');
    const [assignment] = await rows(db, 'SELECT consent FROM vp_org_assignments WHERE org_id=? AND consultant_id=? AND client_id=?',
      [org, req.params.consultant, actor.userId]);
    const consultant = await member(db, org, req.params.consultant);
    if (!assignment || !canReadClient(consultant, actor, { consent: true })) throw bad('Assignment not found.', 404);
    if (Boolean(assignment.consent) === grant) return;
    await db.execute('UPDATE vp_org_assignments SET consent=? WHERE org_id=? AND consultant_id=? AND client_id=?',
      [Number(grant), org, consultant.userId, actor.userId]);
    await audit(db, org, actor.userId, grant ? 'access.granted' : 'access.withdrawn', consultant.userId);
  }, { roles: ['client'] }));

  app.get(workspace + '/clients/:id/summary', orgRoute(async (req, db, org, actor) => {
    const client = await member(db, org, req.params.id);
    const [assignment] = await rows(db, 'SELECT consent FROM vp_org_assignments WHERE org_id=? AND consultant_id=? AND client_id=?',
      [org, actor.userId, req.params.id]);
    if (!canReadClient(actor, client, assignment)) throw bad('Client summary not found.', 404);
    await billing.checkLicence(db, org, 'summaryReads');
    const [stored] = await rows(db, 'SELECT profile FROM vp_career_profiles WHERE user_id=?', [client.userId]);
    const profile = stored ? parseJson(stored.profile) : {};
    const career = profile.career || {};
    const summary = Object.fromEntries(['employment','education','qualifications','skills','transferableSkills','objectives']
      .filter(key => typeof career[key] === 'string' && career[key]).map(key => [key, career[key]]));
    const applications = await rows(db, 'SELECT company,role,status,date FROM applications WHERE userId=? ORDER BY updatedAt DESC,id LIMIT 30', [client.userId]);
    await audit(db, org, actor.userId, 'client-summary.viewed', client.userId);
    return { career: summary, applications };
  }, { roles: ['consultant'] }));

  app.get(workspace + '/audit', orgRoute(async (_req, db, org) => ({
    events: await rows(db, 'SELECT actor_type AS actorType,action,target_id AS targetId,created_at AS createdAt FROM vp_org_events WHERE org_id=? ORDER BY id DESC LIMIT 100', [org])
  }), { roles: ['org-admin'] }));
}

module.exports = { mountAgencies, mountPlatformAgencies };
