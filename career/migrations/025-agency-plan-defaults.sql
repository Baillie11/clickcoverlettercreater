INSERT IGNORE INTO vp_agency_plans (id,name,price_cents,limits_json)
VALUES ('starter','Starter',4900,'{"units":1,"staff":5,"clients":50,"summaryReads":200,"sharedSummaries":true}'),
       ('growth','Growth',9900,'{"units":3,"staff":15,"clients":150,"summaryReads":1000,"sharedSummaries":true}')
