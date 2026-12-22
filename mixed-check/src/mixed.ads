--  Ada side of the mixed Ada/C++ runtime check (milestone 2 of the GHDL in
--  Yosys port).  Everything the C++ side calls has convention C: on wasm32,
--  GNAT-LLVM adds a hidden parameter to convention-Ada subprograms.

with Interfaces.C; use Interfaces.C;

package Mixed is

   type Int_Fn is access function (X : int) return int
     with Convention => C;

   --  C++ calls Ada.
   function Add (A, B : int) return int
     with Export, Convention => C, External_Name => "mixed_add";

   --  Ada calls a C++ callback: returns F (X) + 1.
   function Call_Back (F : Int_Fn; X : int) return int
     with Export, Convention => C, External_Name => "mixed_call_back";

   --  Raises Constraint_Error Depth frames down (each frame holds a
   --  controlled object, one frame re-raises) and handles it here.
   --  Returns the number of finalizations seen (Depth), or a negative
   --  value if the handler did not run as expected.
   function Raise_Handled (Depth : int) return int
     with Export, Convention => C, External_Name => "mixed_raise_handled";

   --  Ada.Text_IO.Put_Line ("ada" & N'Image).
   procedure Put_Number (N : int)
     with Export, Convention => C, External_Name => "mixed_put_number";

   --  Crossing cases.  Not needed by libghdl, they show what is safe.

   --  Raises Program_Error out of Ada into the C++ caller.
   procedure Raise_Out (N : int)
     with Export, Convention => C, External_Name => "mixed_raise_out";

   --  Calls F inside an Ada handler for Program_Error (returns 100 when
   --  the handler runs).
   function Handle_Around (F : Int_Fn; X : int) return int
     with Export, Convention => C, External_Name => "mixed_handle_around";

   --  Calls F in a frame that holds a controlled object, no handler.
   function Cleanup_Around (F : Int_Fn; X : int) return int
     with Export, Convention => C, External_Name => "mixed_cleanup_around";

   --  Calls F inside an Ada handler for Constraint_Error.
   function Guarded_Call (F : Int_Fn; X : int) return int
     with Export, Convention => C, External_Name => "mixed_guarded_call";

   --  Finalizations of the controlled objects above so far.
   function Finalized return int
     with Export, Convention => C, External_Name => "mixed_finalized";

end Mixed;
