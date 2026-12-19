const prisma = require("../../lib/prisma");

// Authentication records and pairing codes are never personal analyses.
const visible = { notIn: [
    "ROOM_TELEGRAM_LINK", "ROOM_TELEGRAM_CODE", "TELEGRAM_LINK", "WHATSAPP_LINK_CODE", "WHATSAPP_BINDING"
] };

class HistoryService {

    async create(data) {

        return prisma.history.create({

            data: {

                title: data.title,

                filename: data.filename,

                type: data.type,

                report: data.report,

                userId: data.userId

            }

        });

    }

    async list(userId) {

        return prisma.history.findMany({

            where: {

                userId,
                type: visible

            },

            orderBy: {

                createdAt: "desc"

            },

            select: {

                id: true,
                title: true,
                filename: true,
                type: true,
                createdAt: true

            }

        });

    }

    async get(id, userId) {

        return prisma.history.findFirst({

            where: {

                id,
                userId,
                type: visible

            }

        });

    }

    async remove(id, userId) {

        const item = await prisma.history.findFirst({

            where: {

                id,
                userId,
                type: visible

            }

        });

        if (!item) {

            throw new Error("Analiza nie istnieje.");

        }

        return prisma.history.delete({

            where: {

                id

            }

        });

    }

}

module.exports = new HistoryService();