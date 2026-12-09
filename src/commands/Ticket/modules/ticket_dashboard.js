import { getColor } from '../../../config/bot.js';
import {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    RoleSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    UserSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
    ComponentType,
    EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { successEmbed, infoEmbed } from '../../../utils/embeds.js';
import { logger } from '../../../utils/logger.js';
import { TitanBotError, ErrorTypes, replyUserError } from '../../../utils/errorHandler.js';
import { getGuildConfig, setGuildConfig } from '../../../services/config/guildConfig.js';
import { getGuildTicketStats } from '../../../utils/database/tickets.js';
import { getUserTicketCount } from '../../../services/ticket.js';
import {
    getTicketPanelStatus,
    messageHasButtonCustomId,
    formatPanelStatusField,
} from '../../../utils/panelStatus.js';
import { startDashboardSession } from '../../../utils/dashboardSession.js';

function buildButtonRow(guildConfig, guildId, disabled = false, panelStatus = null) {
    const dmEnabled = guildConfig.dmOnClose !== false;
    const showRepost = panelStatus?.exists === false && panelStatus?.reason === 'panel_deleted';

    const buttons = [];

    if (showRepost) {
        buttons.push(
            new ButtonBuilder()
                .setCustomId(`ticket_cfg_repost_${guildId}`)
                .setLabel('Repost Panel')
                .setStyle(ButtonStyle.Primary)
                .setEmoji('📌')
                .setDisabled(disabled),
        );
    }

    buttons.push(
        new ButtonBuilder()
            .setCustomId(`ticket_cfg_dm_toggle_${guildId}`)
            .setLabel('DM on Close')
            .setStyle(dmEnabled ? ButtonStyle.Success : ButtonStyle.Danger)
            .setEmoji(dmEnabled ? '📬' : '📭')
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`ticket_cfg_staff_role_btn_${guildId}`)
            .setLabel('Staff Role')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('🛡️')
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`ticket_cfg_delete_${guildId}`)
            .setLabel('Delete System')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('🗑️')
            .setDisabled(disabled),
    );

    return new ActionRowBuilder().addComponents(buttons);
}

async function persistPanelMessageId(client, guildId, guildConfig, messageId) {
    if (!messageId || guildConfig.ticketPanelMessageId === messageId) return;
    guildConfig.ticketPanelMessageId = messageId;
    if (client.db) {
        await setGuildConfig(client, guildId, guildConfig);
    }
}

function buildPanelEmbed(config) {
    return new EmbedBuilder()
        .setTitle('🎫 Fever Client Support')
        .setDescription([
            'Select a category below to open a ticket.',
            '',
            '━━━━━━━━━━━━━━━━━━━━',
            '**🎟️ Ticket categories**',
            '🛠️ **Support** — Get help with Fever Client',
            '🐛 **Client Crashes** — Crashes, bugs or launching issues',
            '💸 **Purchase** — Purchase Fever Client',
            '🎥 **Media** — get media for the client!',
            '',
            '━━━━━━━━━━━━━━━━━━━━',
            '**ⓘ Before You Open One**',
            '**1.** Do not create troll tickets.',
            '**2.** Be patient while waiting for staff.',
            '**3.** Only open one ticket at a time.',
            '━━━━━━━━━━━━━━━━━━━━'
        ].join('\n'))
        .setColor('#2B2D31');
}

function buildPanelButtonRow(config) {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('ticket_select')
            .setPlaceholder('Select a ticket type')
            .setMinValues(1)
            .setMaxValues(1)
            .addOptions([
                {
                    label: 'Support',
                    description: 'Get help with Fever Client',
                    value: 'support',
                    emoji: '🛠️'
                },
                {
                    label: 'Client Crashes',
                    description: 'Crashes, bugs or launching issues',
                    value: 'client_crashes',
                    emoji: '🐛'
                },
                {
                    label: 'Purchase',
                    description: 'Purchase Fever Client',
                    value: 'purchase',
                    emoji: '💸'
                },
                {
                    label: 'Media',
                    description: 'get media for the client!',
                    value: 'media',
                    emoji: '🎥'
                }
            ])
    );
}

async function repostTicketPanel(client, guild, guildConfig, guildId) {
    const channel = await guild.channels.fetch(guildConfig.ticketPanelChannelId).catch(() => null);
    if (!channel) {
        throw new TitanBotError(
            'Panel channel missing',
            ErrorTypes.CONFIGURATION,
            'The configured ticket panel channel no longer exists. Set a new panel channel from the dashboard.',
        );
    }

    const sentPanel = await channel.send({
        embeds: [buildPanelEmbed(guildConfig)],
        components: [buildPanelButtonRow(guildConfig)],
    });

    await persistPanelMessageId(client, guildId, guildConfig, sentPanel.id);
    return sentPanel;
}

function formatCloseDuration(ms) {
    if (ms == null) return '`N/A`';
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor((ms % 3_600_000) / 60_000);
    const seconds = Math.floor((ms % 60_000) / 1000);

    if (hours > 0) return `\`${hours}h ${minutes}m\``;
    if (minutes > 0) return `\`${minutes}m ${seconds}s\``;
    return `\`${seconds}s\``;
}

function formatStats(stats) {
    return [
        `**Open tickets:** ${stats.openTickets ?? 0}`,
        `**Closed tickets:** ${stats.closedTickets ?? 0}`,
        `**Average close time:** ${formatCloseDuration(stats.averageCloseTimeMs)}`,
    ].join('\n');
}

function buildDashboardEmbed(guild, config, stats, panelStatus) {
    const panelField = formatPanelStatusField(panelStatus);
    const embed = new EmbedBuilder()
        .setTitle('🎫 Ticket System Dashboard')
        .setDescription(
            'Manage your server’s ticket settings from here.',
        )
        .setColor(getColor('info'))
        .addFields(
            {
                name: 'Ticket panel',
                value: panelField,
                inline: false,
            },
            {
                name: 'Ticket statistics',
                value: formatStats(stats),
                inline: true,
            },
            {
                name: 'Settings',
                value: [
                    `**Staff role:** ${config.ticketStaffRoleId ? `<@&${config.ticketStaffRoleId}>` : '`Not set`'}`,
                    `**Open ticket category:** ${config.ticketCategoryId ? `<#${config.ticketCategoryId}>` : '`Automatic`'}`,
                    `**Closed ticket category:** ${config.ticketClosedCategoryId ? `<#${config.ticketClosedCategoryId}>` : '`Not set`'}`,
                    `**Max tickets per user:** ${config.maxTicketsPerUser || 3}`,
                    `**DM on close:** ${config.dmOnClose === false ? 'Disabled' : 'Enabled'}`,
                ].join('\n'),
                inline: true,
            },
        )
        .setTimestamp();

    if (guild.iconURL()) {
        embed.setThumbnail(guild.iconURL({ size: 128 }));
    }

    return embed;
}

async function updateLivePanel(client, guild, config, guildId) {
    if (!config.ticketPanelChannelId) return false;
    try {
        const panelStatus = await getTicketPanelStatus(client, guild, config);
        if (panelStatus.recoveredId) {
            await persistPanelMessageId(client, guildId, config, panelStatus.recoveredId);
        }
        if (!panelStatus.exists || !panelStatus.message) return false;

        await panelStatus.message.edit({
            embeds: [buildPanelEmbed(config)],
            components: [buildPanelButtonRow(config)],
        });
        return true;
    } catch (error) {
        logger.warn('Failed to update live ticket panel:', error.message);
        return false;
    }
}

export default {
    prefixOnly: false,

    async execute(interaction, config, client) {
        const guild = interaction.guild;
        const guildId = interaction.guildId;
        const guildConfig = await getGuildConfig(client, guildId);
        const stats = await getGuildTicketStats(guildId);
        const panelStatus = await getTicketPanelStatus(client, guild, guildConfig);

        const embed = buildDashboardEmbed(guild, guildConfig, stats, panelStatus);
        const row = buildButtonRow(guildConfig, guildId, false, panelStatus);

        const response = await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed],
            components: [row],
        });

        if (!response) return;

        startDashboardSession({
            interaction,
            client,
            guildConfig,
            guildId,
            refresh: async () => {
                const freshStats = await getGuildTicketStats(guildId);
                const freshPanelStatus = await getTicketPanelStatus(client, guild, guildConfig);

                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [buildDashboardEmbed(guild, guildConfig, freshStats, freshPanelStatus)],
                    components: [buildButtonRow(guildConfig, guildId, false, freshPanelStatus)],
                });
            },
        });
    },
};
