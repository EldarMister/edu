using System.Collections.Generic;
using System.Linq;

namespace EduPos.Till
{
    // What the server answers. The names are those of the server; the reader ignores the case. Sums come as strings.

    sealed class Named { public string Id { get; set; } public string Name { get; set; } }

    sealed class Access { public bool Admin { get; set; } public bool Terminal { get; set; } public bool Office { get; set; } }

    sealed class Permissions
    {
        public Dictionary<string, bool> Actions { get; set; }
        public Dictionary<string, bool> Sections { get; set; }
        public Dictionary<string, bool> OwnerOperations { get; set; }
        public Dictionary<string, string> Office { get; set; }
        public bool? WorkShiftRequired { get; set; }
    }

    sealed class User
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string Phone { get; set; }
        public string Role { get; set; }
        public string PositionName { get; set; }
        public Access Access { get; set; }
        public Permissions Permissions { get; set; }
    }

    sealed class LoginAnswer
    {
        public string AccessToken { get; set; }
        public string RefreshToken { get; set; }
        public string DeviceToken { get; set; }
        public User User { get; set; }
    }

    sealed class PinStaff { public string Id { get; set; } public string Name { get; set; } public string PositionName { get; set; } }
    sealed class LockAnswer { public string DeviceToken { get; set; } public PinStaff[] Staff { get; set; } }

    sealed class StagePermission { public bool Cancel { get; set; } public bool Edit { get; set; } }

    sealed class CafeSettings
    {
        public bool? ReceiptAutoPrint { get; set; }
        /// <summary>register or waiter: who takes the money.</summary>
        public string PaymentTaker { get; set; }
        public bool RoundOrderTotal { get; set; }
        public bool UseFloorPlan { get; set; }
        public bool GuestSystem { get; set; }
        public bool? HasPackaging { get; set; }
        public Dictionary<string, StagePermission> WaiterOrderPermissions { get; set; }
        public string CafeName { get; set; }
        public string[] PaymentMethods { get; set; }
        public string QrImageUrl { get; set; }
        public Register ReceiptPrintRegister { get; set; }
        public bool FiscalEnabled { get; set; }
        public bool? ReceiptPrintRequestsOnly { get; set; }
    }

    sealed class Table
    {
        public string Id { get; set; }
        public decimal Number { get; set; }
        public string Name { get; set; }
        public int Seats { get; set; }
        public string Status { get; set; }
        public string HallId { get; set; }
        public Named OccupiedBy { get; set; }
        /// <summary>Only on the table of an order.</summary>
        public Named Hall { get; set; }
    }

    class Place { public double X { get; set; } public double Y { get; set; } public double Width { get; set; } public double Height { get; set; } }

    sealed class PlanTable : Place
    {
        public string TableId { get; set; }
        public string Shape { get; set; }
        public string Label { get; set; }
        /// <summary>The table on the till's own, landscape plan; without it the phone's plan is stretched.</summary>
        public Place Wide { get; set; }
    }

    sealed class Hall
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public Table[] Tables { get; set; }
        public PlanTable[] FloorPlan { get; set; }
        public bool? UseFloorPlan { get; set; }
    }

    sealed class Category
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string PathLabel { get; set; }
        public string[] AncestorIds { get; set; }
        public string PrepStation { get; set; }
        public string Title { get { return string.IsNullOrEmpty(PathLabel) ? Name : PathLabel; } }
    }

    sealed class Variant { public string Id { get; set; } public string Name { get; set; } public decimal Price { get; set; } public decimal? Stock { get; set; } }
    sealed class PricedDish { public string Id { get; set; } public string Name { get; set; } public decimal Price { get; set; } }

    sealed class SetPart
    {
        public string Id { get; set; }
        public int Quantity { get; set; }
        public bool Removable { get; set; }
        public bool Replaceable { get; set; }
        public PricedDish Dish { get; set; }
        public PricedDish DishVariant { get; set; }
    }

    sealed class Dish
    {
        public string Id { get; set; }
        public string CategoryId { get; set; }
        public string Name { get; set; }
        public decimal Price { get; set; }
        public string DiscountType { get; set; }
        public decimal DiscountValue { get; set; }
        public bool IsAvailable { get; set; }
        public bool HasModifiers { get; set; }
        public bool AllowIngredientExclusions { get; set; }
        public bool TrackInventory { get; set; }
        public decimal? Stock { get; set; }
        public string PrepStation { get; set; }
        public bool IsSet { get; set; }
        public bool IsWeighted { get; set; }
        /// <summary>weight — grams, volume — millilitres.</summary>
        public string WeightedMeasure { get; set; }
        public decimal? WeightedPriceBase { get; set; }
        public SetPart[] SetComponents { get; set; }
        public Variant[] Variants { get; set; }
        public Variant[] Sizes { get { return Variants ?? new Variant[0]; } }
        public bool Configurable { get { return HasModifiers || AllowIngredientExclusions; } }
    }

    sealed class ModifierOption
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public decimal Price { get; set; }
        public int MaxQuantity { get; set; }
        /// <summary>Chosen at once when the dish is opened for the first time.</summary>
        public bool IsDefault { get; set; }
        public string ReplacesIngredientId { get; set; }
        public string ReplacesIngredientName { get; set; }
        public string ImageUrl { get; set; }
    }

    sealed class ModifierGroup
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string SelectionMode { get; set; }
        public int MinSelections { get; set; }
        public int? MaxSelections { get; set; }
        public ModifierOption[] Options { get; set; }
        /// <summary>One option of the group at a time: picking another replaces it.</summary>
        public bool Single { get { return SelectionMode == "single" || MaxSelections == 1; } }
    }

    sealed class DishModifiers
    {
        public ModifierGroup[] Groups { get; set; }
        public Named[] ExcludableIngredients { get; set; }

        /// <summary>What is already chosen when a dish is opened for the first time; an ingredient is replaced only once.</summary>
        public IEnumerable<string> Defaults()
        {
            var replaced = new HashSet<string>();
            return Groups.SelectMany(group => group.Options).Where(option => option.IsDefault && (string.IsNullOrEmpty(option.ReplacesIngredientId) || replaced.Add(option.ReplacesIngredientId))).Select(option => option.Id).ToList();
        }
    }

    sealed class Modifier
    {
        public string OptionId { get; set; }
        public int Quantity { get; set; }
        public string Name { get; set; }
        public decimal Price { get; set; }
        public string ReplacesIngredientName { get; set; }
    }

    sealed class OrderSetPart
    {
        public string Id { get; set; }
        public string Action { get; set; }
        public string Status { get; set; }
        public string OriginalDishId { get; set; }
        public string OriginalNameSnapshot { get; set; }
        public string OriginalVariantNameSnapshot { get; set; }
        public string FinalDishId { get; set; }
        public string FinalVariantId { get; set; }
        public string FinalNameSnapshot { get; set; }
        public string FinalVariantNameSnapshot { get; set; }
        public int Quantity { get; set; }
    }

    sealed class OrderItem
    {
        public string Id { get; set; }
        public string DishId { get; set; }
        public string DishVariantId { get; set; }
        public string DishNameSnapshot { get; set; }
        public string DishVariantNameSnapshot { get; set; }
        public decimal? WeightGrams { get; set; }
        public decimal PriceSnapshot { get; set; }
        public int Quantity { get; set; }
        public int? RefundedQuantity { get; set; }
        public decimal DiscountAmount { get; set; }
        public decimal FinalPrice { get; set; }
        public string Status { get; set; }
        public string PrepStation { get; set; }
        public string Comment { get; set; }
        public bool Takeaway { get; set; }
        public bool Packed { get; set; }
        public int? GuestNumber { get; set; }
        public string RejectReason { get; set; }
        public string RejectionDecision { get; set; }
        public Modifier[] ModifierSelections { get; set; }
        public string[] ExcludedIngredientIds { get; set; }
        public string[] ExcludedIngredientNames { get; set; }
        public OrderSetPart[] SetComponents { get; set; }

        public string Title { get { return string.IsNullOrEmpty(DishVariantNameSnapshot) ? DishNameSnapshot : DishNameSnapshot + " · " + DishVariantNameSnapshot; } }
        /// <summary>Cancelled or refused: the guest does not pay for it.</summary>
        public bool Inactive { get { return Status == "cancelled" || Status == "rejected"; } }
    }

    /// <summary>A dish and how many of its portions are cancelled (frontend/src/features/waiter/CancelPortions.tsx).</summary>
    sealed class CancelLine
    {
        public OrderItem Item;
        public int Quantity;

        public bool Part { get { return Quantity < Item.Quantity; } }

        /// <summary>One dish is cancelled portion by portion until more is chosen; several picked ones as a whole.</summary>
        public static List<CancelLine> Of(List<OrderItem> items) { return items.Select(item => new CancelLine { Item = item, Quantity = items.Count > 1 ? item.Quantity : 1 }).ToList(); }

        /// <summary>«{count} из {total}» with the numbers of this dish.</summary>
        public string Say(string text) { return Lang.T(text).Replace("{count}", Quantity.ToString()).Replace("{total}", Item.Quantity.ToString()); }

        /// <summary>For the server: a part goes with the number seen at the till, so that a repeated request does not cancel one more.</summary>
        public Body Told(string reason) { return new Body().With("reason", reason).With("quantity", Part ? (object)Quantity : null).With("expectedQuantity", Part ? (object)Item.Quantity : null); }
    }

    sealed class PaymentPart { public string Method { get; set; } public decimal Amount { get; set; } public string Source { get; set; } public Named Cashier { get; set; } }

    sealed class Order
    {
        public string Id { get; set; }
        public string SplitFromOrderId { get; set; }
        public string OrderNumber { get; set; }
        public string Status { get; set; }
        public decimal TotalAmount { get; set; }
        public decimal DiscountAmount { get; set; }
        public string PromotionName { get; set; }
        public decimal? PromotionAmount { get; set; }
        public decimal? LoyaltyDiscount { get; set; }
        public decimal? LoyaltySpent { get; set; }
        public decimal? ServiceChargeAmount { get; set; }
        public decimal? DeliveryFee { get; set; }
        public decimal? PackagingFee { get; set; }
        public bool RoundOrderTotal { get; set; }
        public decimal? RoundingAmount { get; set; }
        public decimal FinalAmount { get; set; }
        public decimal? RefundedAmount { get; set; }
        public string PaymentStatus { get; set; }
        public string PaymentMethod { get; set; }
        public string Comment { get; set; }
        public bool RequiresWaiterDecision { get; set; }
        public string CreatedAt { get; set; }
        public string UpdatedAt { get; set; }
        public string ClosedAt { get; set; }
        public Table Table { get; set; }
        public Named Waiter { get; set; }
        /// <summary>pos, qr, delivery or pickup.</summary>
        public string Source { get; set; }
        public string OrderSourceId { get; set; }
        public string OrderSourceNameSnapshot { get; set; }
        public string ExternalOrderId { get; set; }
        /// <summary>Paid in Atlas: online — the guest has paid already, courier — pays the courier.</summary>
        public string ExternalPayment { get; set; }
        public string DeliveryCustomerName { get; set; }
        public string DeliveryCustomerPhone { get; set; }
        public string DeliveryAddress { get; set; }
        public string PickupTime { get; set; }
        public OrderItem[] Items { get; set; }
        public PaymentPart[] Payments { get; set; }
        public PackagingCharge[] PackagingCharges { get; set; }
        public ReceiptTax[] Taxes { get; set; }
        public string FiscalReceiptNumber { get; set; }
        public string FiscalSign { get; set; }
        public string FiscalError { get; set; }
        /// <summary>Comes with an event: what to say aloud about it.</summary>
        public OrderVoice Voice { get; set; }
    }

    sealed class OrderVoice { public string Text { get; set; } public string WaiterText { get; set; } public bool SuppressWaiter { get; set; } }

    sealed class WorkShift
    {
        public string Id { get; set; }
        public string StartedAt { get; set; }
        public string EndedAt { get; set; }
        public string Status { get; set; }
        public ShiftStats Stats { get; set; }
    }

    sealed class ShiftStats { public int OrdersCount { get; set; } public decimal TotalAmount { get; set; } public int ActiveOrdersCount { get; set; } public decimal? Earnings { get; set; } }
    sealed class ShiftRequest { public string Status { get; set; } }

    sealed class Register { public string Id { get; set; } public int Number { get; set; } public string Name { get; set; } }

    sealed class CashShift
    {
        public string Id { get; set; }
        public decimal ExpectedAmount { get; set; }
        public string CollectionAccountName { get; set; }
        public string OpenedById { get; set; }
        public string OpenedByName { get; set; }
    }

    sealed class CashShiftState
    {
        public bool Enabled { get; set; }
        public bool RequireClosedOrders { get; set; }
        public CashShift Current { get; set; }
        public Register Register { get; set; }
        public Register[] Registers { get; set; }
        /// <summary>The till's name when the cafe has more than one.</summary>
        public string RegisterName { get { return Register != null && Registers != null && Registers.Length > 1 ? Register.Name : null; } }
    }

    sealed class RefundLine { public string ItemId { get; set; } public string Name { get; set; } public int Quantity { get; set; } public decimal Amount { get; set; } }

    /// <summary>What would be given back for the chosen dishes, and how it was paid.</summary>
    class RefundQuote
    {
        public decimal Amount { get; set; }
        public RefundLine[] Items { get; set; }
        public PaymentPart[] PaymentParts { get; set; }
        /// <summary>The return has to be made on the fiscal register as well.</summary>
        public bool RequireFiscalReference { get; set; }
        public string Version { get; set; }
    }

    sealed class Refund : RefundQuote
    {
        public string Id { get; set; }
        public string OrderId { get; set; }
        public string OrderNumber { get; set; }
        public string Source { get; set; }
        public decimal? TableNumber { get; set; }
        public string ItemId { get; set; }
        public string Reason { get; set; }
        /// <summary>pending, approved or rejected.</summary>
        public string Status { get; set; }
        public string RequestedByName { get; set; }
        public string DecidedByName { get; set; }
        public string CreatedAt { get; set; }
        public string DecidedAt { get; set; }
        public string FiscalRefundReference { get; set; }
    }

    sealed class PrintRequest
    {
        public string Id { get; set; }
        /// <summary>request — a waiter asked for it, order — a paid order whose receipt has not been printed.</summary>
        public string Source { get; set; }
        public string OrderId { get; set; }
        public string OrderNumber { get; set; }
        public string OrderSource { get; set; }
        public decimal? TableNumber { get; set; }
        /// <summary>receipt or preliminary.</summary>
        public string Type { get; set; }
        public string WaiterName { get; set; }
        public decimal? Amount { get; set; }
        public string Status { get; set; }
        public string CreatedAt { get; set; }
        public OrderVoice Voice { get; set; }
    }
}
