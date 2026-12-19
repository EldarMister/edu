import { Module } from '@nestjs/common';
import { IngredientsController } from './ingredients.controller';
import { IngredientsService } from './ingredients.service';
import { RecipePreviewController, RecipesController } from './recipes.controller';
import { RecipesService } from './recipes.service';
import { PurchasesController } from './purchases.controller';
import { InvoiceImportController } from './invoice-import.controller';
import { PurchasesService } from './purchases.service';
import { InvoiceMatchingService } from './invoice-matching.service';
import { InvoiceRecognitionService } from './invoice-recognition.service';
import { PurchaseSettlementService } from './purchase-settlement';
import { MovementsController } from './movements.controller';
import { MovementsService } from './movements.service';
import { OrderSaleReturnService } from './order-sale-return';
import { IngredientStockService } from './ingredient-stock.service';
import { WarehouseOverviewController } from './overview.controller';
import { WarehouseOverviewService } from './overview.service';
import { WarehouseLocationsController } from './locations.controller';
import { WarehouseLocationsService } from './locations.service';
import { WarehouseDocumentsController } from './documents.controller';
import { WarehouseDocumentsService } from './documents.service';
import { WarehouseReportsController } from './reports.controller';
import { WarehouseReportsService } from './reports.service';
import { InputVatController } from './input-vat.controller';
import { WarehousePolicyController } from './policy.controller';
import { WarehouseSuppliersModule } from './suppliers';
import { WarehousePackagesModule } from './packages';
import { ProcessingModule } from './processing';
import { MenuModifiersController, MenuModifiersService } from './menu-modifiers';
import { PreparationProductionModule } from './preparation-production';
import { RecipeExportController } from './recipe-export.controller';
import { DirectoryExportController } from './directory-export.controller';

/** Склад: сырьё, техкарты, закупки, движения. */
@Module({
  imports: [WarehouseSuppliersModule, WarehousePackagesModule, ProcessingModule, PreparationProductionModule],
  controllers: [
    InputVatController,
    IngredientsController,
    RecipesController,
    RecipePreviewController,
    RecipeExportController,
    DirectoryExportController,
    PurchasesController,
    InvoiceImportController,
    MovementsController,
    WarehouseOverviewController,
    WarehouseLocationsController,
    WarehouseDocumentsController,
    WarehouseReportsController,
    WarehousePolicyController,
    MenuModifiersController,
  ],
  providers: [
    IngredientsService,
    RecipesService,
    PurchasesService,
    InvoiceMatchingService,
    InvoiceRecognitionService,
    PurchaseSettlementService,
    MovementsService,
    OrderSaleReturnService,
    WarehouseOverviewService,
    WarehouseLocationsService,
    WarehouseDocumentsService,
    WarehouseReportsService,
    IngredientStockService,
    MenuModifiersService,
  ],
  // IngredientStockService используется заказами для списания/возврата сырья.
  // Остальное — для EDU AI: помощник пишет и читает только через штатные сервисы склада.
  exports: [IngredientStockService, RecipesService, MenuModifiersService, IngredientsService, PurchasesService,
    InvoiceMatchingService, InvoiceRecognitionService, WarehouseReportsService, WarehouseDocumentsService, WarehousePackagesModule, PreparationProductionModule],
})
export class WarehouseModule {}
