const express = require('express');
const appointments = require('../services/appointments');
const mailer = require('../mailer');
const { badRequest } = require('../validation');

const router = express.Router();

function handle(handler) {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => handler(req, res))
      .catch((error) => {
        if (error instanceof appointments.ValidationError) return badRequest(res, error.errors);
        if (error instanceof appointments.NotFoundError) {
          return res.status(404).json({ error: error.message });
        }
        next(error);
      });
  };
}

router.get(
  '/',
  handle(async (_req, res) => res.json(await appointments.list()))
);
router.get(
  '/:id',
  handle(async (req, res) => res.json(await appointments.get(req.params.id)))
);

router.post(
  '/',
  handle(async (req, res) => {
    const created = await appointments.create(req.body);
    const { mail, clientMail } = await mailer.notifyCreated(created);
    res.status(201).json({ appointment: created, mail, clientMail });
  })
);

router.put(
  '/:id',
  handle(async (req, res) => res.json(await appointments.update(req.params.id, req.body)))
);
router.patch(
  '/:id/complete',
  handle(async (req, res) => res.json(await appointments.complete(req.params.id)))
);
router.patch(
  '/:id/contacted',
  handle(async (req, res) => {
    // La ruta conserva la conversión histórica del campo a booleano.
    res.json(await appointments.setContacted(req.params.id, Boolean(req.body?.contacted)));
  })
);
router.delete(
  '/:id',
  handle(async (req, res) => res.json(await appointments.remove(req.params.id)))
);

module.exports = router;
