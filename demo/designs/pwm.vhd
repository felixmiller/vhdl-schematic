library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity pwm is
  port (clk  : in std_logic;
        duty : in std_logic_vector(7 downto 0);
        q    : out std_logic);
end entity;

architecture rtl of pwm is
  signal cnt : unsigned(7 downto 0) := (others => '0');
begin
  process (clk)
  begin
    if rising_edge(clk) then
      cnt <= cnt + 1;
    end if;
  end process;
  q <= '1' when cnt < unsigned(duty) else '0';
end architecture;
