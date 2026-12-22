with TC_Report;        use TC_Report;
with TC_Variant_Types; use TC_Variant_Types;

package body TC_Variant is

   procedure Check_Marks (Info : Outer_Acc; When_Text : String) is
   begin
      Check (Info.Mark_Before = 16#5A5A# and then Info.Type_Mode = 16#1111#
             and then not Info.Type_Incomplete
             and then Info.Mark_After = 16#A5A5#,
             "neighbouring components intact " & When_Text);
   end Check_Marks;

   --  The ghdl-browser pattern, as in trans-chap3.adb.
   procedure Set_Array_Init (Info : Outer_Acc) is
   begin
      Info.S := Sub_Array_Init;
   end Set_Array_Init;

   procedure Set_Record_Init (Info : Outer_Acc) is
   begin
      Info.S := Sub_Record_Init;
   end Set_Record_Init;

   procedure Set_Layout (Info : Outer_Acc; I, Scope : Integer) is
   begin
      Info.S.Composite_Layout := (Kind => Var_Scope, I => I, Scope => Scope);
   end Set_Layout;

   procedure Set_Scalar (Info : Outer_Acc; E : Integer) is
   begin
      Info.S := (Kind        => Kind_Type_Scalar,
                 Nocheck_Low => True,
                 Nocheck_Hi  => False,
                 Same_Range  => True,
                 Range_Var   => (Kind => Var_Global, E => E));
   end Set_Scalar;

   procedure Copy_S (Dst, Src : Outer_Acc) is
   begin
      Dst.S := Src.S;
   end Copy_S;

   type Sub_Array is array (1 .. 3) of Sub_Info;

   procedure Run is
      Info  : constant Outer_Acc := new Outer_Info (Kind_Type);
      Other : constant Outer_Acc := new Outer_Info (Kind_Type);
      A     : Sub_Array;
   begin
      Check (Info.S.Kind = Kind_Type_Scalar, "S starts with default kind");
      TC_Report.Info ("Info.S'Constrained = " & Info.S'Constrained'Image);
      Check_Marks (Info, "after allocation");

      Set_Array_Init (Info);
      Check (Info.S.Kind = Kind_Type_Array, "Info.S := Sub_Array_Init sets kind"
             & " (got " & Info.S.Kind'Image & ")");
      Check (Info.S.Kind = Kind_Type_Array
             and then Info.S.Composite_Layout.Kind = Var_None
             and then Info.S.Subtype_Owner = null
             and then Info.S.Owner_Field = null
             and then Info.S.Rec_Fields = null,
             "fields of the new variant are the aggregate's");
      Check_Marks (Info, "after Info.S := Sub_Array_Init");

      Set_Layout (Info, 7, 9);
      Check (Info.S.Composite_Layout.Kind = Var_Scope
             and then Info.S.Composite_Layout.I = 7
             and then Info.S.Composite_Layout.Scope = 9,
             "nested mutable component changes variant");
      Check_Marks (Info, "after nested change");

      Set_Record_Init (Info);
      Check (Info.S.Kind = Kind_Type_Record
             and then Info.S.Composite_Layout.Kind = Var_None,
             "Info.S := Sub_Record_Init resets the nested component");
      Check_Marks (Info, "after Info.S := Sub_Record_Init");

      Set_Scalar (Info, 123);
      Check (Info.S.Kind = Kind_Type_Scalar
             and then Info.S.Nocheck_Low and then not Info.S.Nocheck_Hi
             and then Info.S.Same_Range
             and then Info.S.Range_Var.Kind = Var_Global
             and then Info.S.Range_Var.E = 123,
             "inline aggregate back to the scalar variant");
      Check_Marks (Info, "after inline aggregate");

      Set_Array_Init (Other);
      Other.S.Rec_Fields := new Fields_Array'(1 => 10, 2 => 20);
      Set_Layout (Other, 3, 4);
      Copy_S (Info, Other);
      Check (Info.S.Kind = Kind_Type_Array
             and then Info.S.Rec_Fields /= null
             and then Info.S.Rec_Fields (2) = 20
             and then Info.S.Composite_Layout.Kind = Var_Scope
             and then Info.S.Composite_Layout.Scope = 4,
             "copy S between heap objects");
      Check_Marks (Info, "after copy");
      Check_Marks (Other, "of the source after copy");

      A (2) := Sub_Record_Init;
      Check (A (1).Kind = Kind_Type_Scalar and then A (2).Kind = Kind_Type_Record
             and then A (3).Kind = Kind_Type_Scalar
             and then A (3).Range_Var.Kind = Var_None,
             "array element changes variant, neighbours intact");

      Set_Scalar (Info, 1);
      begin
         Check (Info.S.Composite_Layout.Kind = Var_None,
                "reading a field of the wrong variant: no exception");
      exception
         when Constraint_Error =>
            Check (True, "discriminant check raises Constraint_Error");
      end;
      TC_Report.Info ("Sub_Info'Size =" & Natural'Image (Sub_Info'Size)
            & ", Outer_Info'Max_Size_In_Storage_Elements ="
            & Natural'Image (Natural (Outer_Info'Max_Size_In_Storage_Elements)));
   end Run;
end TC_Variant;
