with Ada.Exceptions;   use Ada.Exceptions;
with Ada.Finalization;
with TC_Report;        use TC_Report;

package body TC_Except is
   Deep_Error : exception;
   Finalized  : Natural := 0;
   Reraised   : Natural := 0;

   type Guard is new Ada.Finalization.Limited_Controlled with null record;
   overriding procedure Finalize (G : in out Guard);

   overriding procedure Finalize (G : in out Guard) is
      pragma Unreferenced (G);
   begin
      Finalized := Finalized + 1;
   end Finalize;

   procedure Recurse (Depth : Natural) is
      G : Guard;
      pragma Unreferenced (G);
   begin
      if Depth = 0 then
         raise Deep_Error with "raised at depth 0";
      elsif Depth = 5 then
         begin
            Recurse (Depth - 1);
         exception
            when Program_Error =>
               Check (False, "wrong handler taken at depth 5");
            when others =>
               Reraised := Reraised + 1;
               raise;
         end;
      else
         Recurse (Depth - 1);
      end if;
   end Recurse;

   procedure Frames is
      Caught : Boolean := False;
   begin
      begin
         Recurse (10);
      exception
         when E : Deep_Error =>
            Caught := True;
            Check (Exception_Message (E) = "raised at depth 0",
                   "message survives propagation: " & Exception_Message (E));
            Check (Exception_Name (E) = "TC_EXCEPT.DEEP_ERROR",
                   "exception name: " & Exception_Name (E));
      end;
      Check (Caught, "exception raised 11 frames down is caught at the top");
      Check (Reraised = 1, "re-raise from 'when others' in a middle frame");
      Check (Finalized = 11,
             "controlled objects finalized during propagation:"
             & Finalized'Image & " of 11");

      for I in 1 .. 1000 loop
         begin
            Recurse (3);
         exception
            when Deep_Error => null;
         end;
      end loop;
      Check (Finalized = 11 + 4000,
             "1000 more raise/catch cycles, objects finalized:"
             & Finalized'Image & " of 4011");
   end Frames;

   type Int_Array is array (1 .. 4) of Integer;
   type Int_Acc is access all Integer with Convention => C;

   Zero     : Integer := 0
     with Volatile, Export, Convention => C, External_Name => "tc_zero";
   Ten      : Integer := 10
     with Volatile, Export, Convention => C, External_Name => "tc_ten";
   Big      : Integer := Integer'Last - 5
     with Volatile, Export, Convention => C, External_Name => "tc_big";
   Null_Ptr : Int_Acc := null
     with Volatile, Export, Convention => C, External_Name => "tc_null_ptr";

   procedure Builtin is
      A : Int_Array := (others => 0);
   begin
      begin
         A (Ten) := 1;
         Check (False, "index check: no exception");
      exception
         when Constraint_Error =>
            Check (True, "index out of range raises Constraint_Error");
      end;

      declare
         Q : Integer;
      begin
         Q := Ten / Zero;
         Check (False, "division by zero: no exception, got" & Q'Image);
      exception
         when Constraint_Error =>
            Check (True, "division by zero raises Constraint_Error");
      end;

      declare
         P : Positive;
      begin
         P := Zero;
         Check (False, "range check: no exception, got" & P'Image);
      exception
         when Constraint_Error =>
            Check (True, "range check raises Constraint_Error");
      end;

      declare
         V : Integer;
      begin
         V := Big + Ten;
         Check (False, "overflow check: no exception, got" & V'Image);
      exception
         when Constraint_Error =>
            Check (True, "integer overflow raises Constraint_Error");
      end;

      declare
         V : Integer;
      begin
         V := Null_Ptr.all;
         Check (False, "null dereference: no exception, read" & V'Image);
      exception
         when Constraint_Error =>
            Check (True, "null dereference raises Constraint_Error");
      end;

      begin
         pragma Assert (Zero = 1, "assertion text");
         Check (False, "pragma Assert: no exception (-gnata)");
      exception
         when E : others =>
            --  System.Assertions.Assert_Failure renames this one.
            Check (Exception_Name (E) = "ADA.ASSERTIONS.ASSERTION_ERROR",
                   "pragma Assert raises " & Exception_Name (E));
      end;
      Check (A (1) = 0, "array untouched");
   end Builtin;
end TC_Except;
