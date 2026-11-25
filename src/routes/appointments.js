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
  handle((_req, res) => res.json(appointments.list()))
);
router.get(
  '/:id',
  handle((req, res) => res.json(appointments.get(req.params.id)))
);

router.post(
  '/',
  handle(async (req, res) => {
    const created = appointments.create(req.body);
    const { mail, clientMail } = await mailer.notifyCreated(created);
    res.status(201).json({ appointment: created, mail, clientMail });
  })
);

router.put(
  '/:id',
  handle((req, res) => res.json(appointments.update(req.params.id, req.body)))
);
router.patch(
  '/:id/complete',
  handle((req, res) => res.json(appointments.complete(req.params.id)))
);
router.patch(
  '/:id/contacted',
  handle((req, res) => {
    // La ruta conserva la conversión histórica del campo a booleano.
    res.json(appointments.setContacted(req.params.id, Boolean(req.body?.contacted)));
  })
);
router.delete(
  '/:id',
  handle((req, res) => res.json(appointments.remove(req.params.id)))
);

module.exports = router;
