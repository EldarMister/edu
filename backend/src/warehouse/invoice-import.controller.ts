import { Controller, ForbiddenException, HttpCode, Post, Query, Req, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { getCafeId } from '../tenant/tenant-context';
import type { InvoicePreview } from './invoice-lines';
import type { InvoiceFile } from './invoice-recognition.worker';
import { InvoiceMatchingService } from './invoice-matching.service';
import { InvoiceRecognitionService } from './invoice-recognition.service';

const importFiles = () => FilesInterceptor('files', 2, { limits: { files: 2, fileSize: 12 * 1024 * 1024, fields: 0, parts: 3 } });

@Controller('admin/warehouse')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.warehouse')
export class InvoiceImportController {
  constructor(private readonly matching: InvoiceMatchingService, private readonly recognition: InvoiceRecognitionService) {}

  @Post('purchases/import/preview') @HttpCode(200)
  @RequirePermission('actions.warehouseReceive', 'actions.warehouseCosts')
  @UseInterceptors(importFiles())
  async preview(@UploadedFiles() files: InvoiceFile[], @CurrentUser() user: AuthUser, @Req() request: Request,
    @Query('supplierId') supplierId?: string): Promise<InvoicePreview> {
    // The document is read first; matching to the catalogue is a separate, programmatic step.
    return this.matching.enrich(await this.recognize(files, user, request, false), typeof supplierId === 'string' ? supplierId : undefined);
  }

  @Post('documents/writeoff-import/preview') @HttpCode(200)
  @RequirePermission('sections.warehouse', 'actions.warehouseWriteoff')
  @UseInterceptors(importFiles())
  async writeoffPreview(@UploadedFiles() files: InvoiceFile[], @CurrentUser() user: AuthUser, @Req() request: Request) {
    const { lines, warnings } = await this.recognize(files, user, request, true);
    return { lines: lines.map(({ name, unit, quantity, details }) => ({ name, unit, quantity, details })), warnings };
  }

  private async recognize(files: InvoiceFile[], user: AuthUser, request: Request, writeoff: boolean): Promise<InvoicePreview> {
    if (!user.cafeId || getCafeId() !== user.cafeId) throw new ForbiddenException('Заведение не назначено');
    const cancel = new AbortController();
    const abort = () => cancel.abort();
    request.res?.once('close', abort);
    try {
      return await this.recognition.recognize(files, { writeoff, signal: cancel.signal });
    } finally {
      request.res?.off('close', abort);
    }
  }
}
