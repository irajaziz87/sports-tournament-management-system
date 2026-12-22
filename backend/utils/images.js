/**
 * Shared handler for  PATCH /api/<resource>/:id/image
 * Saves the new image URL on the document and deletes the old uploaded file.
 */
const ApiError = require('./ApiError');
const { removeUpload } = require('../middleware/upload');
const { logActivity } = require('./activity');

function imageHandler(Model, field, label, { after } = {}) {
  return async (req, res) => {
    const doc = await Model.findById(req.params.id);
    if (!doc) {
      removeUpload(req.file.url);
      throw new ApiError(404, `${label} not found`);
    }
    const old = doc[field];
    doc[field] = req.file.url;
    await doc.save({ validateModifiedOnly: true });
    removeUpload(old);
    if (after) await after(doc, req);
    await logActivity({ actor: req.user, action: 'updated', entityType: Model.modelName, entityId: doc._id, description: `Changed the image of ${label.toLowerCase()} "${doc.name}"` });
    res.json({ success: true, message: 'Image updated', data: doc });
  };
}

module.exports = { imageHandler };
