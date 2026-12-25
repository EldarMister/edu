import {
  Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, UploadedFile as Uploaded, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { getCafeId } from '../tenant/tenant-context';
import { aiCapabilities } from './ai-access';
import { AiBillingService } from './ai-billing.service';
import { AiCatalogService } from './ai-catalog.service';
import { ACCEPTED_FILES, AiChatService, canAttach, type UploadedFile } from './ai-chat.service';
import { AiInsightsService } from './ai-insights.service';
import { AiMemoryService } from './ai-memory.service';
import { modesFor } from './ai-modes';
import { AiProposalsService } from './ai-proposals.service';
import { AiSpeechService } from './ai-speech.service';
import { NEW_CARDS } from './ai-types';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';
import { AiVoiceDto, SendAiMessageDto, SubscribeAiDto, UpdateAiProposalDto } from './edu-ai.dto';

const uploads = () => FilesInterceptor('files', 2, { limits: { files: 2, fileSize: 12 * 1024 * 1024, fields: 0, parts: 3 } });
const voice = () => FileInterceptor('audio', { limits: { files: 1, fileSize: 12 * 1024 * 1024, fields: 2, parts: 4 } });

/**
 * Раздел «EDU AI» в админке. Пользователь, заведение и права берутся из сессии:
 * в запросах нет ни cafeId, ни userId, а чужой диалог или предложение по id не откроется.
 */
@Controller('edu-ai')
@Roles(Role.ADMIN, Role.OWNER)
export class EduAiController {
  constructor(
    private readonly billing: AiBillingService,
    private readonly chat: AiChatService,
    private readonly proposals: AiProposalsService,
    private readonly catalog: AiCatalogService,
    private readonly speech: AiSpeechService,
    private readonly insights: AiInsightsService,
    private readonly memory: AiMemoryService,
    private readonly audit: AuditService,
    @Inject(EDU_AI_CONFIG) private readonly config: EduAiConfig,
  ) {}

  private cafe(user: AuthUser) {
    if (!user.cafeId || getCafeId() !== user.cafeId) throw new ForbiddenException('Заведение не назначено');
    return user.cafeId;
  }

  /** Раздел открыт: включён на сервере, подключён в «Приложениях» и не отключён платформой. */
  private async open(user: AuthUser) {
    const status = await this.billing.status(this.cafe(user));
    if (!status.connected || status.state === 'blocked' || status.state === 'not_connected') throw new ForbiddenException(status.reason ?? 'EDU AI не подключён');
    return status;
  }

  private owner(user: AuthUser) {
    if (user.role !== Role.OWNER) throw new ForbiddenException('Подключением и оплатой EDU AI управляет владелец');
    return this.cafe(user);
  }

  @Get('status')
  async status(@CurrentUser() user: AuthUser) {
    return {
      ...await this.billing.status(this.cafe(user)),
      capabilities: aiCapabilities(user),
      canManage: user.role === Role.OWNER,
      // maxFiles — для прежних версий приложения: они отправляют все файлы одним запросом.
      limits: { maxFileMb: Math.round(this.config.limits.maxFileBytes / 1024 / 1024), maxFiles: this.config.limits.maxFilesPerUpload, maxFilesPerMessage: this.config.limits.maxFilesPerMessage,
        maxMessageChars: this.config.limits.maxMessageChars },
      modes: modesFor(this.config),
      cards: NEW_CARDS,
      attachments: canAttach(user) ? ACCEPTED_FILES : [],
      voice: this.speech.info(),
    };
  }

  @Post('connect') @HttpCode(200)
  async connect(@CurrentUser() user: AuthUser) {
    const status = await this.billing.connect(this.owner(user));
    await this.audit.log({ actor: user, actionType: AuditAction.AI_APP_CONNECTED, entityType: AuditEntity.AI_APP, description: 'Подключено приложение EDU AI' });
    return status;
  }

  @Post('disconnect') @HttpCode(200)
  async disconnect(@CurrentUser() user: AuthUser) {
    const status = await this.billing.disconnect(this.owner(user));
    await this.audit.log({ actor: user, actionType: AuditAction.AI_APP_DISCONNECTED, entityType: AuditEntity.AI_APP, description: 'Отключено приложение EDU AI' });
    return status;
  }

  /** «Перейти на платное использование»: выставляет счёт за месяц EDU AI. */
  @Post('subscribe') @HttpCode(200)
  subscribe(@CurrentUser() user: AuthUser, @Body() dto: SubscribeAiDto) {
    return this.billing.subscribe(this.owner(user), user.name, dto.plan ?? 'basic');
  }

  @Get('conversations')
  async conversations(@CurrentUser() user: AuthUser) {
    await this.open(user);
    return this.chat.list(user);
  }

  @Get('conversations/:id')
  async conversation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    return this.chat.get(user, id);
  }

  @Delete('conversations/:id')
  async removeConversation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    return this.chat.remove(user, id);
  }

  /** Подсказки на главном экране чата: считает сервер, без модели и без списания лимита. */
  @Get('insights')
  async hints(@CurrentUser() user: AuthUser) {
    await this.open(user);
    return this.insights.list(user);
  }

  /** Что помощник помнит об этом пользователе. */
  @Get('memory')
  async memories(@CurrentUser() user: AuthUser) {
    await this.open(user);
    return this.memory.list(user);
  }

  @Delete('memory/:id')
  async forget(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    await this.memory.forget(user, id);
    return { ok: true };
  }

  /** Списки для выбора в редактируемом превью. */
  @Get('options/ingredients')
  async ingredientOptions(@CurrentUser() user: AuthUser) {
    await this.open(user);
    return this.catalog.ingredientOptions(user);
  }

  @Post('attachments') @HttpCode(200)
  @UseInterceptors(uploads())
  async attach(@CurrentUser() user: AuthUser, @UploadedFiles() files: UploadedFile[]) {
    await this.open(user);
    return this.chat.upload(user, files);
  }

  /** Голос в текст: текст возвращается в поле ввода, сама запись нигде не сохраняется. */
  @Post('voice') @HttpCode(200)
  @UseInterceptors(voice())
  async transcribe(@CurrentUser() user: AuthUser, @Uploaded() audio: UploadedFile | undefined, @Body() dto: AiVoiceDto) {
    await this.open(user);
    return this.speech.transcribe(user, audio?.buffer, dto);
  }

  @Post('messages') @HttpCode(200)
  async send(@CurrentUser() user: AuthUser, @Body() dto: SendAiMessageDto) {
    this.cafe(user);
    return this.chat.send(user, dto);
  }

  @Get('proposals/:id')
  async proposal(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    return this.proposals.get(user, id);
  }

  @Patch('proposals/:id')
  async updateProposal(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAiProposalDto) {
    await this.open(user);
    return this.proposals.update(user, id, dto.payload);
  }

  @Post('proposals/:id/confirm') @HttpCode(200)
  async confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    const result = await this.proposals.confirm(user, id);
    // Подсказки на главной считались до этого изменения.
    if (result.outcome === 'applied') this.insights.forget(user);
    return result;
  }

  @Post('proposals/:id/cancel') @HttpCode(200)
  async cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.open(user);
    return this.proposals.cancel(user, id);
  }
}
