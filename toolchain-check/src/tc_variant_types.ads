--  Shapes taken from GHDL src/vhdl/translate/trans.ads: a mutable
--  variant record (S, default discriminant) as a component of a heap
--  allocated variant record, with a nested mutable record (Var_Type) and a
--  subtype range as variant choice.  ghdl-browser reported that GNAT-LLVM
--  miscompiled "Info.S := Aggregate" for this shape.
package TC_Variant_Types is
   type Var_Kind is (Var_None, Var_Global, Var_Local, Var_Scope);

   type Var_Type (Kind : Var_Kind := Var_None) is record
      case Kind is
         when Var_None =>
            null;
         when Var_Global | Var_Local =>
            E : Integer;
         when Var_Scope =>
            I     : Integer;
            Scope : Integer;
      end case;
   end record;

   Null_Var : constant Var_Type := (Kind => Var_None);

   type Info_Kind is
     (Kind_Type_Scalar, Kind_Type_Array, Kind_Type_Record,
      Kind_Type_File, Kind_Type_Protected);
   subtype Kind_Type_Composite is
     Info_Kind range Kind_Type_Array .. Kind_Type_Record;

   type Fields_Array is array (Positive range <>) of Integer;
   type Fields_Array_Acc is access Fields_Array;

   type Outer_Info;
   type Outer_Acc is access Outer_Info;

   type Sub_Info (Kind : Info_Kind := Kind_Type_Scalar) is record
      case Kind is
         when Kind_Type_Scalar =>
            Nocheck_Low : Boolean := False;
            Nocheck_Hi  : Boolean := False;
            Same_Range  : Boolean := False;
            Range_Var   : Var_Type := Null_Var;
         when Kind_Type_Composite =>
            Composite_Layout : Var_Type;
            Subtype_Owner    : Outer_Acc := null;
            Owner_Field      : Outer_Acc := null;
            Rec_Fields       : Fields_Array_Acc;
         when Kind_Type_File | Kind_Type_Protected =>
            null;
      end case;
   end record;

   Sub_Array_Init : constant Sub_Info :=
     (Kind             => Kind_Type_Array,
      Composite_Layout => Null_Var,
      Subtype_Owner    => null,
      Owner_Field      => null,
      Rec_Fields       => null);

   Sub_Record_Init : constant Sub_Info :=
     (Kind             => Kind_Type_Record,
      Composite_Layout => Null_Var,
      Subtype_Owner    => null,
      Owner_Field      => null,
      Rec_Fields       => null);

   type Base_Info (Kind : Info_Kind := Kind_Type_Scalar) is record
      case Kind is
         when Kind_Type_Scalar =>
            Range_Type : Integer := 0;
         when others =>
            Base_Type   : Integer := 0;
            Bounds_Type : Integer := 0;
      end case;
   end record;

   type Outer_Kind is (Kind_Type, Kind_Object, Kind_Other);

   type Outer_Info (Kind : Outer_Kind) is record
      Mark_Before : Integer := 16#5A5A#;
      case Kind is
         when Kind_Type =>
            Type_Mode       : Integer := 16#1111#;
            B               : Base_Info;
            S               : Sub_Info;
            Type_Incomplete : Boolean := False;
            Mark_After      : Integer := 16#A5A5#;
         when Kind_Object =>
            Object_Var : Var_Type;
         when Kind_Other =>
            null;
      end case;
   end record;
end TC_Variant_Types;
